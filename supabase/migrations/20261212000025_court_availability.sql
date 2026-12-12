-- Disponibilidad de cada pista que publica el club.
-- Sin franjas, la pista se reserva en el horario de la sede (como hasta ahora).
-- Con franjas, los jugadores SOLO pueden reservar dentro de ellas (p. ej. «pista 3: lunes 9:00–14:00»).

create table public.court_availability (
  id uuid primary key default gen_random_uuid(),
  court_id uuid not null references public.courts (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  opens_at time not null,
  closes_at time not null,
  created_at timestamptz not null default now(),
  check (closes_at > opens_at)
);
comment on column public.court_availability.weekday is 'Día ISO: 1 = lunes … 7 = domingo';
create index court_availability_court_idx on public.court_availability (court_id, weekday);

create or replace function private.court_availability_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select organization_id into new.organization_id from public.courts where id = new.court_id;
  return new;
end;
$$;
revoke execute on function private.court_availability_org() from public, anon, authenticated;
create trigger court_availability_org before insert or update on public.court_availability
  for each row execute function private.court_availability_org();

alter table public.court_availability enable row level security;
create policy "court_availability: lectura como el club" on public.court_availability for select to anon, authenticated
  using ((select private.can_read_club(organization_id)));
create policy "court_availability: el club crea" on public.court_availability for insert to authenticated
  with check ((select private.can_manage_club((select c.organization_id from public.courts c where c.id = court_id))));
create policy "court_availability: el club borra" on public.court_availability for delete to authenticated
  using ((select private.can_manage_club(organization_id)));
revoke all on public.court_availability from anon, authenticated;
grant select on public.court_availability to anon, authenticated;
grant insert, delete on public.court_availability to authenticated;
grant all on public.court_availability to service_role;

-- Las reservas de jugadores tienen que caber en una franja (si la pista tiene franjas)
create or replace function private.check_court_availability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_start timestamp;
  v_end timestamp;
begin
  if new.kind <> 'booking' or new.status <> 'confirmed' then return new; end if;
  if not exists (select 1 from public.court_availability where court_id = new.court_id) then return new; end if;
  select o.time_zone into v_tz from public.organizations o where o.id = new.organization_id;
  v_start := new.starts_at at time zone v_tz;
  v_end := new.ends_at at time zone v_tz;
  if not exists (
    select 1 from public.court_availability a
    where a.court_id = new.court_id
      and a.weekday = extract(isodow from v_start)::smallint
      and v_start::time >= a.opens_at
      and v_end::date = v_start::date
      and v_end::time <= a.closes_at
  ) then
    raise exception 'outside_hours';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_court_availability() from public, anon, authenticated;
create trigger bookings_check_court_availability before insert on public.bookings
  for each row execute function private.check_court_availability();
