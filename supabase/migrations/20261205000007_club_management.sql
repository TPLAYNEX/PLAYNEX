-- PLAYNEX · 0007 · Gestión del club: sedes, horarios, pistas, precios,
-- ajustes de reserva y equipo.

-- Permisos ------------------------------------------------------------------

-- Gestionan la configuración del club: owner, manager y la plataforma.
create or replace function private.can_manage_club(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_role(org_id, array['owner', 'manager']::public.member_role[])
      or private.is_platform_staff();
$$;

-- Los datos de un club verificado son públicos (página del club, buscador).
create or replace function private.is_org_public(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organizations where id = org_id and status = 'active');
$$;

create or replace function private.can_read_club(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_public(org_id)
      or private.is_org_member(org_id)
      or private.is_platform_staff();
$$;

-- Sedes ---------------------------------------------------------------------
create table public.venues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  address_line text check (char_length(address_line) <= 200),
  city text not null check (char_length(city) between 2 and 80),
  postal_code text check (char_length(postal_code) <= 20),
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  phone text check (char_length(phone) <= 30),
  amenities text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index venues_organization_id_idx on public.venues (organization_id);
create trigger venues_set_updated_at before update on public.venues
  for each row execute function private.set_updated_at();

-- Las tablas hijas copian organization_id de su sede (para RLS rápida).
create or replace function private.set_org_from_venue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select v.organization_id into new.organization_id
  from public.venues v where v.id = new.venue_id;
  if new.organization_id is null then
    raise exception 'Sede inexistente' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Horario de apertura (un tramo por día; 24:00 = medianoche) ---------------
create table public.venue_opening_hours (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  opens_at time not null,
  closes_at time not null,
  check (closes_at > opens_at),
  unique (venue_id, weekday)
);

comment on column public.venue_opening_hours.weekday is 'Día ISO: 1 = lunes … 7 = domingo';

create trigger venue_opening_hours_org before insert or update on public.venue_opening_hours
  for each row execute function private.set_org_from_venue();

-- Cierres (festivos, vacaciones) -----------------------------------------
create table public.venue_closures (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text check (char_length(reason) <= 120),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create index venue_closures_venue_idx on public.venue_closures (venue_id, starts_on);
create trigger venue_closures_org before insert or update on public.venue_closures
  for each row execute function private.set_org_from_venue();

-- Pistas --------------------------------------------------------------------
create type public.court_type as enum ('indoor', 'outdoor', 'covered');

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  sport_id uuid not null references public.sports (id),
  name text not null check (char_length(name) between 1 and 60),
  court_type public.court_type not null default 'indoor',
  is_panoramic boolean not null default false,
  has_lighting boolean not null default true,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, name)
);

create index courts_organization_id_idx on public.courts (organization_id);
create trigger courts_org before insert or update on public.courts
  for each row execute function private.set_org_from_venue();
create trigger courts_set_updated_at before update on public.courts
  for each row execute function private.set_updated_at();

-- Ajustes de reserva y cancelación (uno por organización) ----------------
create table public.booking_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  durations smallint[] not null default '{60,90,120}'
    check (cardinality(durations) between 1 and 6 and durations <@ '{30,45,60,75,90,105,120,150,180}'::smallint[]),
  slot_step_minutes smallint not null default 30 check (slot_step_minutes in (15, 30, 60)),
  min_advance_minutes integer not null default 0 check (min_advance_minutes between 0 and 10080),
  max_advance_days integer not null default 14 check (max_advance_days between 1 and 365),
  free_cancel_hours integer not null default 24 check (free_cancel_hours between 0 and 168),
  late_cancel_refund_percent smallint not null default 0 check (late_cancel_refund_percent between 0 and 100),
  updated_at timestamptz not null default now()
);

create trigger booking_settings_set_updated_at before update on public.booking_settings
  for each row execute function private.set_updated_at();

create or replace function private.create_booking_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.booking_settings (organization_id) values (new.id)
  on conflict (organization_id) do nothing;
  return new;
end;
$$;

create trigger organizations_booking_settings after insert on public.organizations
  for each row execute function private.create_booking_settings();

insert into public.booking_settings (organization_id)
select id from public.organizations
on conflict (organization_id) do nothing;

-- Tarifas -------------------------------------------------------------------
create type public.customer_type as enum ('general', 'member');

create table public.price_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  court_id uuid references public.courts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  weekdays smallint[] not null
    check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  starts_at time not null,
  ends_at time not null,
  price_per_hour_cents integer not null check (price_per_hour_cents between 0 and 10000000),
  customer_type public.customer_type not null default 'general',
  valid_from date,
  valid_to date,
  priority smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);

comment on column public.price_rules.court_id is 'null = todas las pistas del club';
comment on column public.price_rules.price_per_hour_cents is 'Precio por hora en céntimos, en la moneda de la organización';

create index price_rules_organization_id_idx on public.price_rules (organization_id);
create trigger price_rules_set_updated_at before update on public.price_rules
  for each row execute function private.set_updated_at();

create or replace function private.price_rule_court_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.court_id is not null and not exists (
    select 1 from public.courts c where c.id = new.court_id and c.organization_id = new.organization_id
  ) then
    raise exception 'La pista no pertenece a este club' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger price_rules_court_check before insert or update on public.price_rules
  for each row execute function private.price_rule_court_check();

-- RLS: mismo patrón en todas las tablas del club --------------------------
do $$
declare
  t text;
begin
  foreach t in array array['venues', 'venue_opening_hours', 'venue_closures', 'courts', 'booking_settings', 'price_rules']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "%s: lectura pública o del equipo" on public.%I for select to anon, authenticated using ((select private.can_read_club(organization_id)))',
      t, t);
    execute format(
      'create policy "%s: el club crea" on public.%I for insert to authenticated with check ((select private.can_manage_club(organization_id)))',
      t, t);
    execute format(
      'create policy "%s: el club edita" on public.%I for update to authenticated using ((select private.can_manage_club(organization_id))) with check ((select private.can_manage_club(organization_id)))',
      t, t);
    execute format(
      'create policy "%s: el club elimina" on public.%I for delete to authenticated using ((select private.can_manage_club(organization_id)))',
      t, t);
  end loop;
end;
$$;

-- Equipo del club -----------------------------------------------------------

-- Añadir (o cambiar el rol de) un miembro por email. Solo owner o plataforma.
create or replace function public.add_organization_member(
  p_organization_id uuid,
  p_email text,
  p_role public.member_role
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if not (private.has_org_role(p_organization_id, array['owner']::public.member_role[])
          or private.is_platform_staff()) then
    return 'forbidden';
  end if;

  select id into target from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if target is null then
    return 'not_found';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (p_organization_id, target, p_role)
  on conflict (organization_id, user_id) do update set role = excluded.role;

  return 'ok';
end;
$$;

revoke all on function public.add_organization_member(uuid, text, public.member_role) from public, anon;
grant execute on function public.add_organization_member(uuid, text, public.member_role) to authenticated;

-- Lista del equipo con nombres (y emails solo para quien gestiona el club).
create or replace function public.list_organization_members(p_organization_id uuid)
returns table (user_id uuid, role public.member_role, display_name text, email text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  manager boolean := private.can_manage_club(p_organization_id);
begin
  if not (private.is_org_member(p_organization_id) or private.is_platform_staff()) then
    return;
  end if;

  return query
  select m.user_id,
         m.role,
         coalesce(p.display_name, p.first_name, 'Usuario'),
         case when manager then u.email::text end,
         m.created_at
  from public.organization_members m
  left join public.profiles p on p.id = m.user_id
  left join auth.users u on u.id = m.user_id
  where m.organization_id = p_organization_id
  order by array_position(array['owner','manager','staff','coach','referee']::public.member_role[], m.role), m.created_at;
end;
$$;

revoke all on function public.list_organization_members(uuid) from public, anon;
grant execute on function public.list_organization_members(uuid) to authenticated;
