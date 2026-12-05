-- PLAYNEX · 0008 · Reservas de pistas
-- Todas las reglas críticas viven aquí: sin solapes (restricción de exclusión),
-- precio calculado en el servidor, horario, cierres, antelación y duraciones.

create type public.booking_status as enum ('confirmed', 'cancelled');
create type public.booking_kind as enum ('booking', 'block');
create type public.booking_source as enum ('app', 'club');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  court_id uuid not null references public.courts (id),
  kind public.booking_kind not null default 'booking',
  status public.booking_status not null default 'confirmed',
  source public.booking_source not null default 'app',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  period tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  price_cents integer check (price_cents >= 0),
  currency char(3),
  customer_name text check (char_length(customer_name) <= 120),
  note text check (char_length(note) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- La garantía central: una pista no puede tener dos reservas activas solapadas.
  constraint bookings_no_overlap exclude using gist (court_id with =, period with &&) where (status = 'confirmed')
);

create index bookings_org_starts_idx on public.bookings (organization_id, starts_at);
create index bookings_created_by_idx on public.bookings (created_by, starts_at);

create trigger bookings_set_updated_at before update on public.bookings
  for each row execute function private.set_updated_at();

create trigger audit_bookings_cancel
  after update of status on public.bookings
  for each row when (old.status is distinct from new.status)
  execute function private.audit_row_change('id');

-- Personal del club que trabaja con la agenda.
create or replace function private.is_org_staff(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_role(org_id, array['owner', 'manager', 'staff', 'coach']::public.member_role[])
      or private.is_platform_staff();
$$;

alter table public.bookings enable row level security;

-- Lectura: el jugador sus reservas; el personal del club, las de su club.
-- Nadie escribe directamente: solo a través de las funciones de abajo.
create policy "bookings: propias o del club"
  on public.bookings for select
  to authenticated
  using (created_by = (select auth.uid()) or (select private.is_org_staff(organization_id)));

-- Precio ----------------------------------------------------------------------
-- Misma regla que packages/core/src/clubs/pricing.ts (findPriceRule).
create or replace function private.booking_price_cents(
  p_org uuid,
  p_court uuid,
  p_local_date date,
  p_local_start time,
  p_minutes integer,
  p_customer public.customer_type
)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select round(r.price_per_hour_cents * p_minutes / 60.0)::integer
  from public.price_rules r
  where r.organization_id = p_org
    and (r.court_id is null or r.court_id = p_court)
    and extract(isodow from p_local_date)::smallint = any (r.weekdays)
    and p_local_start >= r.starts_at
    and p_local_start < r.ends_at
    and (r.valid_from is null or p_local_date >= r.valid_from)
    and (r.valid_to is null or p_local_date <= r.valid_to)
    and (r.customer_type = 'general' or p_customer = 'member')
  order by r.priority * 100
         + (case when r.customer_type = p_customer then 10 else 0 end)
         + (case when r.court_id is not null then 1 else 0 end) desc
  limit 1;
$$;

-- Reserva de un jugador -------------------------------------------------------
create or replace function public.create_booking(
  p_court_id uuid,
  p_starts_at timestamptz,
  p_minutes integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_court record;
  v_settings record;
  v_hours record;
  v_local timestamp;
  v_date date;
  v_minute integer;
  v_price integer;
  v_id uuid;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select c.id, c.venue_id, c.organization_id, c.is_active, o.status, o.time_zone, o.currency
    into v_court
  from public.courts c
  join public.organizations o on o.id = c.organization_id
  where c.id = p_court_id;

  if not found or not v_court.is_active or v_court.status <> 'active' then
    raise exception 'court_unavailable';
  end if;

  select * into v_settings from public.booking_settings where organization_id = v_court.organization_id;
  if not (p_minutes = any (v_settings.durations)) then
    raise exception 'invalid_duration';
  end if;

  v_local := p_starts_at at time zone v_court.time_zone;
  v_date := v_local::date;
  v_minute := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
  if extract(second from v_local) <> 0 or v_minute % v_settings.slot_step_minutes <> 0 then
    raise exception 'invalid_start';
  end if;

  if p_starts_at < now() + make_interval(mins => v_settings.min_advance_minutes) then
    raise exception 'too_soon';
  end if;
  if p_starts_at > now() + make_interval(days => v_settings.max_advance_days) then
    raise exception 'too_far';
  end if;

  select * into v_hours from public.venue_opening_hours
  where venue_id = v_court.venue_id and weekday = extract(isodow from v_date)::smallint;
  if not found
     or v_minute < extract(epoch from v_hours.opens_at) / 60
     or v_minute + p_minutes > extract(epoch from v_hours.closes_at) / 60 then
    raise exception 'outside_hours';
  end if;

  if exists (
    select 1 from public.venue_closures
    where venue_id = v_court.venue_id and v_date between starts_on and ends_on
  ) then
    raise exception 'club_closed';
  end if;

  v_price := private.booking_price_cents(v_court.organization_id, p_court_id, v_date, v_local::time, p_minutes, 'general');
  if v_price is null then
    raise exception 'no_price';
  end if;

  if (select count(*) from public.bookings
      where created_by = uid and status = 'confirmed' and kind = 'booking' and ends_at > now()) >= 4 then
    raise exception 'too_many_bookings';
  end if;

  begin
    insert into public.bookings (organization_id, court_id, kind, source, starts_at, ends_at, price_cents, currency, created_by)
    values (v_court.organization_id, p_court_id, 'booking', 'app', p_starts_at,
            p_starts_at + make_interval(mins => p_minutes), v_price, v_court.currency, uid)
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  return v_id;
end;
$$;

-- Reserva o bloqueo hecho por el club (teléfono, mostrador, clases) --------
create or replace function public.create_club_booking(
  p_court_id uuid,
  p_starts_at timestamptz,
  p_minutes integer,
  p_kind public.booking_kind,
  p_customer_name text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_court record;
  v_local timestamp;
  v_price integer;
  v_id uuid;
begin
  select c.id, c.organization_id, o.time_zone, o.currency into v_court
  from public.courts c join public.organizations o on o.id = c.organization_id
  where c.id = p_court_id;
  if not found then
    raise exception 'court_unavailable';
  end if;

  -- Reservas: propietario, gerente o recepción. Bloqueos: también entrenadores.
  if not (private.has_org_role(v_court.organization_id, array['owner', 'manager', 'staff']::public.member_role[])
          or private.is_platform_staff()
          or (p_kind = 'block' and private.has_org_role(v_court.organization_id, array['coach']::public.member_role[]))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_minutes < 15 or p_minutes > 720 then
    raise exception 'invalid_duration';
  end if;

  if p_kind = 'booking' then
    v_local := p_starts_at at time zone v_court.time_zone;
    v_price := private.booking_price_cents(v_court.organization_id, p_court_id, v_local::date, v_local::time, p_minutes, 'general');
  end if;

  begin
    insert into public.bookings (organization_id, court_id, kind, source, starts_at, ends_at, price_cents, currency, customer_name, note, created_by)
    values (v_court.organization_id, p_court_id, p_kind, 'club', p_starts_at,
            p_starts_at + make_interval(mins => p_minutes), v_price,
            case when v_price is null then null else v_court.currency end,
            nullif(trim(p_customer_name), ''), nullif(trim(p_note), ''), auth.uid())
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  return v_id;
end;
$$;

-- Cancelar ----------------------------------------------------------------------
create or replace function public.cancel_booking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_booking record;
  v_settings record;
  v_is_staff boolean;
  v_late boolean;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'not_found';
  end if;

  v_is_staff := private.has_org_role(v_booking.organization_id, array['owner', 'manager', 'staff']::public.member_role[])
                or private.is_platform_staff()
                or (v_booking.kind = 'block' and v_booking.created_by = uid);

  if not v_is_staff and v_booking.created_by is distinct from uid then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  if not v_is_staff and v_booking.starts_at <= now() then
    raise exception 'already_started';
  end if;

  select * into v_settings from public.booking_settings where organization_id = v_booking.organization_id;
  v_late := now() > v_booking.starts_at - make_interval(hours => v_settings.free_cancel_hours);

  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = uid
  where id = p_booking_id;

  return jsonb_build_object(
    'late', v_late,
    'refund_percent', case when v_late then v_settings.late_cancel_refund_percent else 100 end
  );
end;
$$;

-- Disponibilidad pública (solo huecos ocupados, sin datos personales) -------
create or replace function public.get_court_availability(p_org uuid, p_from timestamptz, p_to timestamptz)
returns table (court_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select b.court_id, b.starts_at, b.ends_at
  from public.bookings b
  where b.organization_id = p_org
    and b.status = 'confirmed'
    and b.starts_at < p_to
    and b.ends_at > p_from
    and p_to - p_from <= interval '3 days'
    and private.can_read_club(p_org);
$$;

-- Agenda del club (con nombres) --------------------------------------------------
create or replace function public.get_club_agenda(p_org uuid, p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, court_id uuid, kind public.booking_kind, status public.booking_status, source public.booking_source,
  starts_at timestamptz, ends_at timestamptz, price_cents integer, currency char(3), who text, note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_org_staff(p_org) then
    return;
  end if;
  return query
  select b.id, b.court_id, b.kind, b.status, b.source, b.starts_at, b.ends_at, b.price_cents, b.currency,
         coalesce(b.customer_name, p.display_name, p.first_name, 'Jugador')::text,
         b.note
  from public.bookings b
  left join public.profiles p on p.id = b.created_by and b.source = 'app'
  where b.organization_id = p_org
    and b.starts_at < p_to
    and b.ends_at > p_from
    and p_to - p_from <= interval '8 days'
  order by b.starts_at;
end;
$$;

-- Mis reservas (con datos del club y de la pista) -----------------------------
create or replace function public.get_my_bookings()
returns table (
  id uuid, status public.booking_status, starts_at timestamptz, ends_at timestamptz,
  price_cents integer, currency char(3), court_name text, club_name text, club_slug text, time_zone text,
  free_cancel_hours integer, late_cancel_refund_percent smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.status, b.starts_at, b.ends_at, b.price_cents, b.currency, c.name, o.name, o.slug::text, o.time_zone,
         s.free_cancel_hours, s.late_cancel_refund_percent
  from public.bookings b
  join public.courts c on c.id = b.court_id
  join public.organizations o on o.id = b.organization_id
  join public.booking_settings s on s.organization_id = b.organization_id
  where b.created_by = auth.uid() and b.kind = 'booking' and b.source = 'app'
  order by b.starts_at desc
  limit 100;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'create_booking(uuid, timestamptz, integer)',
    'create_club_booking(uuid, timestamptz, integer, public.booking_kind, text, text)',
    'cancel_booking(uuid)',
    'get_club_agenda(uuid, timestamptz, timestamptz)',
    'get_my_bookings()'
  ]
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

revoke all on function public.get_court_availability(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_court_availability(uuid, timestamptz, timestamptz) to anon, authenticated;
