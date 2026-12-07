-- PLAYNEX · 0013 · Pagos online preparados y DESACTIVADOS (fase 5)
--
-- Mientras el propietario no tenga cuenta de Stripe, todo se paga en el club.
-- Esta migración deja lista la estructura:
--   · platform_settings.payments → {"enabled": false, "fee_bps": 0, "fee_fixed_cents": 0}
--   · cada club conecta su cuenta de Stripe (Stripe Connect) y activa los pagos
--   · tabla payments: cada cobro y devolución, escrita SOLO por el servidor
--     (aviso firmado de Stripe con la clave de servicio), nunca por el navegador.
-- Cómo activarlo: docs/PAGOS.md.

create table public.platform_settings (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.platform_settings (key, value)
values ('payments', '{"enabled": false, "provider": "stripe", "fee_bps": 0, "fee_fixed_cents": 0}')
on conflict (key) do nothing;

alter table public.platform_settings enable row level security;

-- Se puede leer (la web necesita saber si los pagos están activos); solo super_admin cambia
create policy "platform settings: lectura" on public.platform_settings for select to anon, authenticated using (true);
create policy "platform settings: solo super_admin" on public.platform_settings for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

create trigger platform_settings_audit
  after update on public.platform_settings
  for each row execute function private.audit_row_change('key');

-- Cuenta de cobro de cada club --------------------------------------------------------------
alter table public.organizations
  add column stripe_account_id text check (stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
  add column online_payments_enabled boolean not null default false;

-- Un club solo puede activar el cobro online si la plataforma lo tiene activo y su cuenta está conectada
create or replace function private.organizations_guard_payments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stripe_account_id is distinct from old.stripe_account_id and auth.uid() is not null and not private.is_platform_staff() then
    -- La cuenta solo la fija el servidor al terminar la conexión con Stripe
    new.stripe_account_id := old.stripe_account_id;
  end if;
  if new.online_payments_enabled and (
       new.stripe_account_id is null
       or not coalesce((select (value ->> 'enabled')::boolean from public.platform_settings where key = 'payments'), false)
     ) then
    new.online_payments_enabled := false;
  end if;
  return new;
end;
$$;

create trigger organizations_guard_payments
  before update on public.organizations
  for each row execute function private.organizations_guard_payments();

-- Pagos -----------------------------------------------------------------------------------------
create type public.payment_kind as enum ('booking', 'match_share', 'tournament_entry');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded', 'partially_refunded');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id uuid references auth.users (id) on delete set null,
  kind public.payment_kind not null,
  reference_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  refunded_cents integer not null default 0 check (refunded_cents >= 0),
  status public.payment_status not null default 'pending',
  provider text not null default 'stripe',
  provider_checkout_id text unique,
  provider_payment_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (refunded_cents <= amount_cents),
  check (platform_fee_cents <= amount_cents)
);

create index payments_org_idx on public.payments (organization_id, created_at desc);
create index payments_user_idx on public.payments (user_id, created_at desc);
create index payments_reference_idx on public.payments (kind, reference_id);

create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function private.set_updated_at();

create trigger payments_audit
  after insert or update on public.payments
  for each row execute function private.audit_row_change('id');

alter table public.payments enable row level security;

-- Cada uno ve los suyos; el club, los suyos; finanzas y super_admin, todos. Nadie escribe desde la web.
create policy "payments: lectura"
  on public.payments for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.can_manage_club(organization_id))
    or exists (select 1 from public.platform_roles where user_id = (select auth.uid()) and role in ('super_admin', 'finance'))
  );

revoke insert, update, delete on public.payments from anon, authenticated;

-- El servidor (clave de servicio) registra cada evento de Stripe: idempotente por provider_checkout_id
create or replace function public.record_payment_event(
  p_checkout_id text,
  p_payment_id text,
  p_status public.payment_status,
  p_refunded_cents integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payments
  set status = p_status,
      provider_payment_id = coalesce(p_payment_id, provider_payment_id),
      refunded_cents = coalesce(p_refunded_cents, refunded_cents)
  where provider_checkout_id = p_checkout_id;
  if not found then
    raise exception 'payment_not_found';
  end if;
end;
$$;

revoke execute on function public.record_payment_event(text, text, public.payment_status, integer) from public, anon, authenticated;
grant execute on function public.record_payment_event(text, text, public.payment_status, integer) to service_role;

-- ¿Están activos los pagos online? (la web lo consulta para mostrar «pagar ahora» o «pago en el club»)
create or replace function public.payments_enabled(p_org uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (value ->> 'enabled')::boolean from public.platform_settings where key = 'payments'), false)
     and (p_org is null or coalesce((select online_payments_enabled from public.organizations where id = p_org), false));
$$;

grant execute on function public.payments_enabled(uuid) to anon, authenticated;
revoke execute on function private.organizations_guard_payments() from public, anon, authenticated;
