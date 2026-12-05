-- PLAYNEX · 0009 · Partidos abiertos, resultados y nivel dinámico (fase 6)
--
-- Un jugador abre un partido (en una pista reservada en PLAYNEX o en otro
-- sitio), otros de su nivel se apuntan en el equipo 1 o 2, y al terminar
-- un equipo anota el resultado y el otro lo confirma. Con el resultado
-- confirmado, el nivel de los cuatro jugadores se ajusta solo.
--
-- Todas las escrituras pasan por funciones (RPC) que validan las reglas;
-- las tablas solo se pueden leer.

create type public.match_status as enum ('open', 'full', 'played', 'cancelled');
create type public.match_result_status as enum ('pending', 'confirmed', 'disputed');

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id),
  organization_id uuid references public.organizations (id) on delete set null,
  court_id uuid references public.courts (id) on delete set null,
  booking_id uuid unique references public.bookings (id) on delete set null,
  location_name text check (char_length(location_name) between 2 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  level_min numeric(3, 2) not null check (level_min between 0 and 7),
  level_max numeric(3, 2) not null check (level_max between 0 and 7),
  competitive boolean not null default true,
  max_players smallint not null default 4 check (max_players in (2, 4)),
  price_per_player_cents integer check (price_per_player_cents >= 0),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  note text check (char_length(note) <= 280),
  status public.match_status not null default 'open',
  created_by uuid not null references auth.users (id) on delete cascade,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (level_min <= level_max),
  check (ends_at > starts_at),
  check (organization_id is not null or location_name is not null)
);

comment on table public.matches is 'Partidos abiertos: buscan jugadores de un rango de nivel. Escrituras solo por RPC.';

create index matches_starts_at_idx on public.matches (starts_at) where status in ('open', 'full');
create index matches_created_by_idx on public.matches (created_by);

create trigger matches_set_updated_at
  before update on public.matches
  for each row execute function private.set_updated_at();

create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  team smallint not null check (team in (1, 2)),
  joined_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

create index match_players_user_idx on public.match_players (user_id);

create table public.match_results (
  match_id uuid primary key references public.matches (id) on delete cascade,
  -- [[juegos equipo 1, juegos equipo 2], ...] — de 1 a 3 sets
  sets jsonb not null,
  winner_team smallint not null check (winner_team in (1, 2)),
  status public.match_result_status not null default 'pending',
  submitted_by uuid not null references auth.users (id) on delete cascade,
  submitted_team smallint not null check (submitted_team in (1, 2)),
  submitted_at timestamptz not null default now(),
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz
);

create table public.level_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  sport_id uuid not null references public.sports (id),
  match_id uuid references public.matches (id) on delete set null,
  level_before numeric(3, 2) not null,
  level_after numeric(3, 2) not null,
  created_at timestamptz not null default now()
);

create index level_history_user_idx on public.level_history (user_id, created_at desc);

comment on table public.level_history is 'Cambio de nivel de cada jugador tras cada partido competitivo confirmado.';

-- Lectura: la comunidad (usuarios con sesión) ve los partidos; nadie escribe directamente.
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_results enable row level security;
alter table public.level_history enable row level security;

create policy "matches: la comunidad los ve"
  on public.matches for select to authenticated using (true);
create policy "match players: la comunidad los ve"
  on public.match_players for select to authenticated using (true);
create policy "match results: la comunidad los ve"
  on public.match_results for select to authenticated using (true);
create policy "level history: la comunidad lo ve"
  on public.level_history for select to authenticated using (true);

revoke insert, update, delete on public.matches, public.match_players, public.match_results, public.level_history
  from anon, authenticated;

-- El nivel solo lo cambian los partidos (o la plataforma) --------------------
create or replace function private.player_level_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Ajuste automático tras un partido confirmado (private.apply_match_levels).
  if coalesce(current_setting('playnex.level_update', true), '') = 'on' then
    return new;
  end if;

  if auth.uid() is null or private.is_platform_staff() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.level_source := 'self_assessment';
    new.reliability := 0;
    new.matches_played := 0;
    return new;
  end if;

  if old.level_source <> 'self_assessment' or old.matches_played > 0 then
    raise exception 'El nivel ya no se puede autoevaluar: lo determinan tus partidos'
      using errcode = '42501';
  end if;

  new.level_source := 'self_assessment';
  new.reliability := old.reliability;
  new.matches_played := old.matches_played;
  new.user_id := old.user_id;
  new.sport_id := old.sport_id;
  return new;
end;
$$;

-- Nombre visible de un jugador en la comunidad
create or replace function private.player_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    p.display_name,
    nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(left(p.last_name, 1) || '.', '')), ''),
    'Jugador'
  )
  from public.profiles p
  where p.id = p_user_id;
$$;

-- Validación de sets: 6-0…6-4, 7-5, 7-6. Devuelve el equipo ganador o null.
create or replace function private.match_winner(p_sets jsonb)
returns smallint
language plpgsql
immutable
set search_path = ''
as $$
declare
  s jsonb;
  a integer;
  b integer;
  w1 integer := 0;
  w2 integer := 0;
begin
  if jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) not between 1 and 3 then
    return null;
  end if;
  for s in select value from jsonb_array_elements(p_sets) loop
    -- después de que un equipo gane 2 sets no puede haber más
    if w1 = 2 or w2 = 2 then
      return null;
    end if;
    if jsonb_typeof(s) <> 'array' or jsonb_array_length(s) <> 2
       or jsonb_typeof(s -> 0) <> 'number' or jsonb_typeof(s -> 1) <> 'number' then
      return null;
    end if;
    a := (s ->> 0)::integer;
    b := (s ->> 1)::integer;
    if not ((greatest(a, b) = 6 and least(a, b) between 0 and 4)
            or (greatest(a, b) = 7 and least(a, b) in (5, 6))) then
      return null;
    end if;
    if a > b then w1 := w1 + 1; else w2 := w2 + 1; end if;
  end loop;
  if w1 = w2 then
    return null;
  end if;
  return case when w1 > w2 then 1 else 2 end;
end;
$$;

-- Ajuste de nivel tipo Elo, por equipos (misma fórmula que packages/core/src/matches/level.ts):
--   esperado E1 = 1 / (1 + 10^((media2 − media1) / 2))
--   cambio = K × margen × (resultado − esperado)
--   K = 0,30 (menos de 5 partidos), 0,20 (menos de 15), 0,12 (después)
--   margen = 1 + min(|juegos1 − juegos2|, 8) / 16   (de 1 a 1,5)
create or replace function private.apply_match_levels(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match record;
  v_res record;
  g1 integer;
  g2 integer;
  a1 numeric;
  a2 numeric;
  e1 numeric;
  s1 numeric;
  m numeric;
  k numeric;
  delta numeric;
  v_new numeric;
  r record;
begin
  select * into v_match from public.matches where id = p_match_id;
  select * into v_res from public.match_results where match_id = p_match_id;

  select coalesce(sum((s ->> 0)::integer), 0), coalesce(sum((s ->> 1)::integer), 0)
    into g1, g2
  from jsonb_array_elements(v_res.sets) s;

  select avg(psp.level) filter (where mp.team = 1), avg(psp.level) filter (where mp.team = 2)
    into a1, a2
  from public.match_players mp
  join public.player_sport_profiles psp on psp.user_id = mp.user_id and psp.sport_id = v_match.sport_id
  where mp.match_id = p_match_id;

  e1 := 1 / (1 + power(10::numeric, (a2 - a1) / 2));
  s1 := case when v_res.winner_team = 1 then 1 else 0 end;
  m := 1 + least(abs(g1 - g2), 8)::numeric / 16;

  perform set_config('playnex.level_update', 'on', true);

  for r in
    select mp.team, psp.id, psp.user_id, psp.level, psp.matches_played
    from public.match_players mp
    join public.player_sport_profiles psp on psp.user_id = mp.user_id and psp.sport_id = v_match.sport_id
    where mp.match_id = p_match_id
  loop
    k := case when r.matches_played < 5 then 0.30 when r.matches_played < 15 then 0.20 else 0.12 end;
    delta := k * m * (case when r.team = 1 then s1 - e1 else (1 - s1) - (1 - e1) end);
    v_new := round(greatest(0, least(7, r.level + delta)), 2);

    update public.player_sport_profiles
    set level = v_new,
        level_source = 'computed',
        matches_played = matches_played + 1,
        reliability = least(100, reliability + 10)
    where id = r.id;

    insert into public.level_history (user_id, sport_id, match_id, level_before, level_after)
    values (r.user_id, v_match.sport_id, p_match_id, r.level, v_new);
  end loop;

  perform set_config('playnex.level_update', 'off', true);
end;
$$;

-- Nivel del jugador para un deporte (null si no ha hecho el cuestionario)
create or replace function private.player_level(p_user_id uuid, p_sport_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select level from public.player_sport_profiles where user_id = p_user_id and sport_id = p_sport_id;
$$;

-- Crear partido ------------------------------------------------------------------
-- Con pista: reserva la pista a nombre del creador (mismas reglas que una reserva).
-- Sin pista: un partido en otro sitio, con nombre del lugar.
create or replace function public.create_match(
  p_starts_at timestamptz,
  p_minutes integer,
  p_level_min numeric,
  p_level_max numeric,
  p_court_id uuid default null,
  p_location_name text default null,
  p_competitive boolean default true,
  p_note text default null,
  p_team smallint default 1
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_sport uuid;
  v_level numeric;
  v_booking uuid;
  v_org uuid;
  v_price integer;
  v_currency char(3);
  v_id uuid;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if p_court_id is not null then
    select sport_id into v_sport from public.courts where id = p_court_id;
    if not found then
      raise exception 'court_unavailable';
    end if;
  else
    select id into v_sport from public.sports where code = 'padel';
    if char_length(coalesce(trim(p_location_name), '')) < 2 then
      raise exception 'location_required';
    end if;
    if p_minutes is null or p_minutes not between 30 and 300 then
      raise exception 'invalid_duration';
    end if;
    if p_starts_at <= now() then
      raise exception 'too_soon';
    end if;
  end if;

  v_level := private.player_level(uid, v_sport);
  if v_level is null then
    raise exception 'no_level';
  end if;
  if p_level_min is null or p_level_max is null or p_level_min < 0 or p_level_max > 7 or p_level_min > p_level_max then
    raise exception 'invalid_level_range';
  end if;
  if v_level < p_level_min or v_level > p_level_max then
    raise exception 'level_out_of_range';
  end if;
  if p_team not in (1, 2) then
    raise exception 'invalid_team';
  end if;

  if p_court_id is not null then
    v_booking := public.create_booking(p_court_id, p_starts_at, p_minutes);
    select organization_id, price_cents, currency into v_org, v_price, v_currency
    from public.bookings where id = v_booking;
  end if;

  insert into public.matches (
    sport_id, organization_id, court_id, booking_id, location_name, starts_at, ends_at,
    level_min, level_max, competitive, price_per_player_cents, currency, note, created_by
  ) values (
    v_sport, v_org, p_court_id, v_booking,
    case when p_court_id is null then trim(p_location_name) end,
    p_starts_at, p_starts_at + make_interval(mins => p_minutes),
    p_level_min, p_level_max, coalesce(p_competitive, true),
    case when v_price is not null then ceil(v_price / 4.0)::integer end, v_currency,
    nullif(trim(coalesce(p_note, '')), ''), uid
  )
  returning id into v_id;

  insert into public.match_players (match_id, user_id, team) values (v_id, uid, p_team);
  return v_id;
end;
$$;

-- Unirse a un partido -----------------------------------------------------------
create or replace function public.join_match(p_match_id uuid, p_team smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_match record;
  v_level numeric;
  v_count integer;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- Bloquea el partido para que dos personas no ocupen la misma plaza a la vez
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_match.status <> 'open' then
    raise exception 'match_not_open';
  end if;
  if v_match.starts_at <= now() then
    raise exception 'already_started';
  end if;
  if exists (select 1 from public.match_players where match_id = p_match_id and user_id = uid) then
    raise exception 'already_joined';
  end if;
  if p_team not in (1, 2) then
    raise exception 'invalid_team';
  end if;

  v_level := private.player_level(uid, v_match.sport_id);
  if v_level is null then
    raise exception 'no_level';
  end if;
  if v_level < v_match.level_min or v_level > v_match.level_max then
    raise exception 'level_out_of_range';
  end if;

  if (select count(*) from public.match_players where match_id = p_match_id and team = p_team) >= v_match.max_players / 2 then
    raise exception 'team_full';
  end if;

  insert into public.match_players (match_id, user_id, team) values (p_match_id, uid, p_team);

  select count(*) into v_count from public.match_players where match_id = p_match_id;
  if v_count >= v_match.max_players then
    update public.matches set status = 'full' where id = p_match_id;
  end if;
end;
$$;

-- Salir de un partido (el creador no puede salir: lo cancela) ---------------------
create or replace function public.leave_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_match record;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if not exists (select 1 from public.match_players where match_id = p_match_id and user_id = uid) then
    raise exception 'not_a_player';
  end if;
  if v_match.created_by = uid then
    raise exception 'creator_cannot_leave';
  end if;
  if v_match.status not in ('open', 'full') or v_match.starts_at <= now() then
    raise exception 'already_started';
  end if;

  delete from public.match_players where match_id = p_match_id and user_id = uid;
  update public.matches set status = 'open' where id = p_match_id and status = 'full';
end;
$$;

-- Cancelar un partido (creador o plataforma): también libera la pista -------------
create or replace function public.cancel_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_match record;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_match.created_by is distinct from uid and not private.is_platform_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_match.status not in ('open', 'full') then
    raise exception 'already_cancelled';
  end if;
  if v_match.starts_at <= now() then
    raise exception 'already_started';
  end if;

  update public.matches set status = 'cancelled', cancelled_at = now() where id = p_match_id;
  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = uid
  where id = v_match.booking_id and status = 'confirmed';
end;
$$;

-- Si se cancela la reserva de la pista (jugador o club), el partido se cancela
create or replace function private.cancel_match_on_booking_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.matches
    set status = 'cancelled', cancelled_at = now()
    where booking_id = new.id and status in ('open', 'full');
  end if;
  return new;
end;
$$;

create trigger bookings_cancel_match
  after update of status on public.bookings
  for each row execute function private.cancel_match_on_booking_cancel();

-- Resultado: un equipo lo anota y el otro lo confirma o lo discute ------------------
create or replace function public.submit_match_result(p_match_id uuid, p_sets jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_match record;
  v_team smallint;
  v_winner smallint;
  v_existing record;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  select team into v_team from public.match_players where match_id = p_match_id and user_id = uid;
  if v_team is null then
    raise exception 'not_a_player' using errcode = '42501';
  end if;
  if v_match.status not in ('full', 'played') then
    raise exception 'match_not_full';
  end if;
  if v_match.starts_at > now() then
    raise exception 'not_started';
  end if;

  v_winner := private.match_winner(p_sets);
  if v_winner is null then
    raise exception 'invalid_score';
  end if;

  select * into v_existing from public.match_results where match_id = p_match_id;
  if found then
    if v_existing.status = 'confirmed' then
      raise exception 'result_confirmed';
    end if;
    if v_existing.status = 'pending' and v_existing.submitted_team <> v_team then
      raise exception 'result_awaiting_you';
    end if;
    update public.match_results
    set sets = p_sets, winner_team = v_winner, status = 'pending',
        submitted_by = uid, submitted_team = v_team, submitted_at = now(),
        confirmed_by = null, confirmed_at = null
    where match_id = p_match_id;
  else
    insert into public.match_results (match_id, sets, winner_team, submitted_by, submitted_team)
    values (p_match_id, p_sets, v_winner, uid, v_team);
  end if;
end;
$$;

create or replace function public.confirm_match_result(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_match record;
  v_team smallint;
  v_res record;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  select team into v_team from public.match_players where match_id = p_match_id and user_id = uid;
  if v_team is null then
    raise exception 'not_a_player' using errcode = '42501';
  end if;
  select * into v_res from public.match_results where match_id = p_match_id;
  if not found or v_res.status <> 'pending' then
    raise exception 'no_pending_result';
  end if;
  if v_res.submitted_team = v_team then
    raise exception 'other_team_must_confirm';
  end if;

  update public.match_results
  set status = 'confirmed', confirmed_by = uid, confirmed_at = now()
  where match_id = p_match_id;
  update public.matches set status = 'played' where id = p_match_id;

  if v_match.competitive then
    perform private.apply_match_levels(p_match_id);
  end if;
end;
$$;

create or replace function public.dispute_match_result(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_team smallint;
  v_res record;
begin
  select team into v_team from public.match_players where match_id = p_match_id and user_id = uid;
  if v_team is null then
    raise exception 'not_a_player' using errcode = '42501';
  end if;
  select * into v_res from public.match_results where match_id = p_match_id for update;
  if not found or v_res.status <> 'pending' then
    raise exception 'no_pending_result';
  end if;
  if v_res.submitted_team = v_team then
    raise exception 'other_team_must_confirm';
  end if;
  update public.match_results set status = 'disputed' where match_id = p_match_id;
end;
$$;

-- Lecturas para la web -------------------------------------------------------------
create or replace function private.match_json(p_match_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id,
    'status', m.status,
    'starts_at', m.starts_at,
    'ends_at', m.ends_at,
    'level_min', m.level_min,
    'level_max', m.level_max,
    'competitive', m.competitive,
    'max_players', m.max_players,
    'price_per_player_cents', m.price_per_player_cents,
    'currency', m.currency,
    'note', m.note,
    'created_by', m.created_by,
    'location_name', m.location_name,
    'club_name', o.name,
    'club_slug', o.slug,
    'city', v.city,
    'court_name', c.name,
    'time_zone', coalesce(o.time_zone, (select time_zone from public.profiles where id = m.created_by), 'Europe/Madrid'),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', mp.user_id,
        'name', private.player_name(mp.user_id),
        'level', private.player_level(mp.user_id, m.sport_id),
        'team', mp.team
      ) order by mp.joined_at)
      from public.match_players mp where mp.match_id = m.id
    ), '[]'::jsonb),
    'result', (
      select jsonb_build_object(
        'sets', r.sets, 'winner_team', r.winner_team, 'status', r.status, 'submitted_team', r.submitted_team
      )
      from public.match_results r where r.match_id = m.id
    ),
    'level_changes', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', h.user_id, 'before', h.level_before, 'after', h.level_after))
      from public.level_history h where h.match_id = m.id
    ), '[]'::jsonb)
  )
  from public.matches m
  left join public.organizations o on o.id = m.organization_id
  left join public.courts c on c.id = m.court_id
  left join public.venues v on v.id = c.venue_id
  where m.id = p_match_id;
$$;

create or replace function public.get_match(p_match_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.match_json(p_match_id)
  where auth.uid() is not null and exists (select 1 from public.matches where id = p_match_id);
$$;

-- Partidos abiertos o completos que aún no han empezado (máximo 31 días vista)
create or replace function public.list_open_matches(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.match_json(m.id) order by m.starts_at), '[]'::jsonb)
  from public.matches m
  where auth.uid() is not null
    and m.status in ('open', 'full')
    and m.starts_at > greatest(p_from, now())
    and m.starts_at < least(p_to, now() + interval '31 days');
$$;

create or replace function public.get_my_matches()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.match_json(m.id) order by m.starts_at desc), '[]'::jsonb)
  from (
    select m.id, m.starts_at
    from public.matches m
    join public.match_players mp on mp.match_id = m.id and mp.user_id = auth.uid()
    order by m.starts_at desc
    limit 50
  ) m;
$$;

-- Ficha pública de un jugador dentro de la comunidad
create or replace function public.get_player_card(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'name', private.player_name(p.id),
    'level', psp.level,
    'level_source', psp.level_source,
    'reliability', psp.reliability,
    'matches_played', coalesce(psp.matches_played, 0),
    'wins', (
      select count(*) from public.match_players mp
      join public.match_results r on r.match_id = mp.match_id and r.status = 'confirmed'
      where mp.user_id = p.id and r.winner_team = mp.team
    ),
    'losses', (
      select count(*) from public.match_players mp
      join public.match_results r on r.match_id = mp.match_id and r.status = 'confirmed'
      where mp.user_id = p.id and r.winner_team <> mp.team
    ),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('at', h.created_at, 'before', h.level_before, 'after', h.level_after, 'match_id', h.match_id)
                       order by h.created_at)
      from (select * from public.level_history where user_id = p.id order by created_at desc limit 30) h
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(private.match_json(x.id) order by x.starts_at desc)
      from (
        select m.id, m.starts_at from public.matches m
        join public.match_players mp on mp.match_id = m.id and mp.user_id = p.id
        where m.status = 'played'
        order by m.starts_at desc limit 10
      ) x
    ), '[]'::jsonb)
  )
  from public.profiles p
  left join public.player_sport_profiles psp
    on psp.user_id = p.id and psp.sport_id = (select id from public.sports where code = 'padel')
  where p.id = p_user_id and auth.uid() is not null;
$$;

-- Permisos de ejecución -------------------------------------------------------------
revoke execute on function
  public.create_match(timestamptz, integer, numeric, numeric, uuid, text, boolean, text, smallint),
  public.join_match(uuid, smallint),
  public.leave_match(uuid),
  public.cancel_match(uuid),
  public.submit_match_result(uuid, jsonb),
  public.confirm_match_result(uuid),
  public.dispute_match_result(uuid),
  public.get_match(uuid),
  public.list_open_matches(timestamptz, timestamptz),
  public.get_my_matches(),
  public.get_player_card(uuid)
from public, anon;

grant execute on function
  public.create_match(timestamptz, integer, numeric, numeric, uuid, text, boolean, text, smallint),
  public.join_match(uuid, smallint),
  public.leave_match(uuid),
  public.cancel_match(uuid),
  public.submit_match_result(uuid, jsonb),
  public.confirm_match_result(uuid),
  public.dispute_match_result(uuid),
  public.get_match(uuid),
  public.list_open_matches(timestamptz, timestamptz),
  public.get_my_matches(),
  public.get_player_card(uuid)
to authenticated;

revoke execute on function
  private.player_name(uuid), private.match_winner(jsonb), private.apply_match_levels(uuid),
  private.player_level(uuid, uuid), private.match_json(uuid), private.cancel_match_on_booking_cancel()
from public, anon, authenticated;
