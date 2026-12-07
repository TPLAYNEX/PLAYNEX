-- PLAYNEX · 0011 · Ligas, americanos, rankings y estadísticas (fase 8)
--
-- · Liga: un formato más de torneo (todos contra todos, una jornada por semana).
-- · Americano: evento de jugadores sueltos que rotan de pareja; lo organiza
--   cualquiera (jugador o club) y admite invitados sin cuenta.
-- · Rankings: por nivel y por puntos de torneo (último año).
-- · Estadísticas del club: reservas, ocupación, ingresos y horas punta.

alter type public.tournament_format add value if not exists 'league';

-- Americanos --------------------------------------------------------------------------
create type public.americano_status as enum ('open', 'in_progress', 'finished', 'cancelled');

create table public.americanos (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id),
  organization_id uuid references public.organizations (id) on delete set null,
  name text not null check (char_length(name) between 3 and 120),
  starts_at timestamptz not null,
  location_name text not null check (char_length(location_name) between 2 and 120),
  time_zone text not null default 'Europe/Madrid',
  max_players smallint not null default 8 check (max_players in (4, 8, 12, 16, 20, 24, 28, 32)),
  points_per_match smallint not null default 24 check (points_per_match between 8 and 64),
  rounds smallint check (rounds between 1 and 31),
  status public.americano_status not null default 'open',
  created_by uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index americanos_starts_idx on public.americanos (starts_at) where status in ('open', 'in_progress');

create trigger americanos_set_updated_at
  before update on public.americanos
  for each row execute function private.set_updated_at();

create table public.americano_players (
  id uuid primary key default gen_random_uuid(),
  americano_id uuid not null references public.americanos (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  guest_name text check (char_length(guest_name) between 2 and 60),
  created_at timestamptz not null default now(),
  check (user_id is not null or guest_name is not null),
  unique (americano_id, user_id)
);

create table public.americano_matches (
  id uuid primary key default gen_random_uuid(),
  americano_id uuid not null references public.americanos (id) on delete cascade,
  round smallint not null check (round between 1 and 31),
  court smallint not null check (court between 1 and 8),
  team1_p1 uuid not null references public.americano_players (id) on delete cascade,
  team1_p2 uuid not null references public.americano_players (id) on delete cascade,
  team2_p1 uuid not null references public.americano_players (id) on delete cascade,
  team2_p2 uuid not null references public.americano_players (id) on delete cascade,
  score1 smallint check (score1 >= 0),
  score2 smallint check (score2 >= 0),
  unique (americano_id, round, court)
);

create or replace function private.is_americano_organizer(p_americano_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.americanos where id = p_americano_id and created_by = auth.uid())
      or private.is_platform_staff();
$$;

-- Los marcadores no pasan de los puntos del partido
create or replace function private.americano_score_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_points smallint;
begin
  if new.score1 is not null or new.score2 is not null then
    select points_per_match into v_points from public.americanos where id = new.americano_id;
    if new.score1 is null or new.score2 is null or new.score1 + new.score2 > v_points or new.score1 + new.score2 = 0 then
      raise exception 'invalid_score' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger americano_matches_score_check
  before insert or update on public.americano_matches
  for each row execute function private.americano_score_check();

alter table public.americanos enable row level security;
alter table public.americano_players enable row level security;
alter table public.americano_matches enable row level security;

-- Un americano se comparte por enlace: cualquiera puede verlo
create policy "americanos: se ven por enlace" on public.americanos for select to anon, authenticated using (true);
create policy "americanos: crea un usuario" on public.americanos for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "americanos: edita quien organiza" on public.americanos for update to authenticated
  using ((select private.is_americano_organizer(id))) with check ((select private.is_americano_organizer(id)));
create policy "americanos: borra quien organiza" on public.americanos for delete to authenticated
  using ((select private.is_americano_organizer(id)));

create policy "americano players: se ven" on public.americano_players for select to anon, authenticated using (true);
create policy "americano players: añade quien organiza" on public.americano_players for insert to authenticated
  with check ((select private.is_americano_organizer(americano_id)));
create policy "americano players: quita quien organiza o el propio jugador" on public.americano_players for delete to authenticated
  using ((select private.is_americano_organizer(americano_id)) or user_id = (select auth.uid()));

create policy "americano matches: se ven" on public.americano_matches for select to anon, authenticated using (true);
create policy "americano matches: crea quien organiza" on public.americano_matches for insert to authenticated
  with check ((select private.is_americano_organizer(americano_id)));
create policy "americano matches: edita quien organiza" on public.americano_matches for update to authenticated
  using ((select private.is_americano_organizer(americano_id))) with check ((select private.is_americano_organizer(americano_id)));
create policy "americano matches: borra quien organiza" on public.americano_matches for delete to authenticated
  using ((select private.is_americano_organizer(americano_id)));

-- Apuntarse uno mismo (si quedan plazas y no ha empezado)
create or replace function public.join_americano(p_americano_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_a record;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_a from public.americanos where id = p_americano_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_a.status <> 'open' or exists (select 1 from public.americano_matches where americano_id = p_americano_id) then
    raise exception 'americano_closed';
  end if;
  if exists (select 1 from public.americano_players where americano_id = p_americano_id and user_id = uid) then
    raise exception 'already_joined';
  end if;
  if (select count(*) from public.americano_players where americano_id = p_americano_id) >= v_a.max_players then
    raise exception 'americano_full';
  end if;
  insert into public.americano_players (americano_id, user_id) values (p_americano_id, uid);
end;
$$;

-- Lectura completa con nombres
create or replace function public.get_americano(p_americano_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'name', a.name, 'starts_at', a.starts_at, 'location_name', a.location_name,
    'time_zone', a.time_zone, 'max_players', a.max_players, 'points_per_match', a.points_per_match,
    'rounds', a.rounds, 'status', a.status, 'created_by', a.created_by,
    'organizer_name', private.player_name(a.created_by),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'user_id', p.user_id,
        'name', coalesce(p.guest_name, private.player_name(p.user_id))
      ) order by p.created_at)
      from public.americano_players p where p.americano_id = a.id
    ), '[]'::jsonb),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'round', m.round, 'court', m.court,
        'team1', jsonb_build_array(m.team1_p1, m.team1_p2), 'team2', jsonb_build_array(m.team2_p1, m.team2_p2),
        'score1', m.score1, 'score2', m.score2
      ) order by m.round, m.court)
      from public.americano_matches m where m.americano_id = a.id
    ), '[]'::jsonb)
  )
  from public.americanos a
  where a.id = p_americano_id;
$$;

create or replace function public.list_americanos()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by (x ->> 'starts_at')), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', a.id, 'name', a.name, 'starts_at', a.starts_at, 'location_name', a.location_name,
      'time_zone', a.time_zone, 'max_players', a.max_players, 'status', a.status,
      'players', (select count(*) from public.americano_players p where p.americano_id = a.id),
      'mine', a.created_by = auth.uid()
        or exists (select 1 from public.americano_players p where p.americano_id = a.id and p.user_id = auth.uid())
    ) as x
    from public.americanos a
    where a.status in ('open', 'in_progress') and a.starts_at > now() - interval '1 day'
       or (auth.uid() is not null and (a.created_by = auth.uid()
           or exists (select 1 from public.americano_players p where p.americano_id = a.id and p.user_id = auth.uid())))
    order by a.starts_at desc
    limit 100
  ) s;
$$;

-- Rankings -------------------------------------------------------------------------------
-- Por nivel: jugadores con al menos un partido competitivo confirmado.
-- Por puntos: torneos del último año (campeón 100, final 60, semis 36, cuartos 20, octavos 10, participar 5).
create or replace function public.get_rankings(p_kind text default 'level', p_limit integer default 100)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with padel as (select id from public.sports where code = 'padel'),
  by_level as (
    select psp.user_id, psp.level::numeric as value, psp.matches_played
    from public.player_sport_profiles psp, padel
    where psp.sport_id = padel.id and psp.matches_played > 0
  ),
  ko as (
    select category_id, max(round) as total
    from public.tournament_matches where phase = 'knockout' group by category_id
  ),
  stages as (
    select tt.player1_id, tt.player2_id,
      exists (
        select 1 from public.tournament_matches m join ko on ko.category_id = m.category_id
        where m.category_id = tt.category_id and m.phase = 'knockout' and m.round = ko.total and m.winner_team_id = tt.id
      ) as champion,
      (select max(m.round) from public.tournament_matches m
       where m.category_id = tt.category_id and m.phase = 'knockout' and m.status <> 'bye'
         and tt.id in (m.team1_id, m.team2_id)) as best_round,
      (select total from ko where ko.category_id = tt.category_id) as total,
      exists (select 1 from public.tournament_matches m
              where m.category_id = tt.category_id and m.status = 'played' and tt.id in (m.team1_id, m.team2_id)) as played
    from public.tournament_teams tt
    join public.tournaments t on t.id = tt.tournament_id
    where tt.status = 'registered' and t.status in ('in_progress', 'finished') and t.ends_on >= current_date - 365
  ),
  team_points as (
    select player1_id, player2_id,
      case
        when champion then 100
        when best_round is not null and best_round = total then 60
        when best_round is not null and total - best_round = 1 then 36
        when best_round is not null and total - best_round = 2 then 20
        when best_round is not null and total - best_round = 3 then 10
        when played then 5
        else 0
      end as pts
    from stages
  ),
  by_points as (
    select u as user_id, sum(pts)::numeric as value, count(*) as matches_played
    from team_points, lateral (values (player1_id), (player2_id)) v(u)
    group by u having sum(pts) > 0
  ),
  chosen as (
    select * from by_level where p_kind = 'level'
    union all
    select * from by_points where p_kind = 'points'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'position', r.pos, 'user_id', r.user_id, 'name', private.player_name(r.user_id),
    'value', r.value, 'count', r.matches_played
  ) order by r.pos), '[]'::jsonb)
  from (
    select c.*, rank() over (order by c.value desc) as pos
    from chosen c
    order by c.value desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
  ) r;
$$;

-- Estadísticas del club (equipo del club) -------------------------------------------------
create or replace function public.get_club_stats(p_org uuid, p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_from timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 365));
  v_open_hours numeric;
  v_courts integer;
  v_result jsonb;
begin
  if not private.is_org_staff(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select time_zone into v_tz from public.organizations where id = p_org;
  select count(*) into v_courts from public.courts where organization_id = p_org and is_active;

  -- Horas de apertura semanales × semanas del periodo × pistas
  select coalesce(sum(extract(epoch from (closes_at - opens_at)) / 3600), 0) * (least(greatest(p_days, 1), 365) / 7.0) * v_courts
    into v_open_hours
  from public.venue_opening_hours where organization_id = p_org;

  select jsonb_build_object(
    'days', least(greatest(p_days, 1), 365),
    'bookings', count(*) filter (where b.kind = 'booking' and b.status = 'confirmed'),
    'cancelled', count(*) filter (where b.kind = 'booking' and b.status = 'cancelled'),
    'blocks', count(*) filter (where b.kind = 'block' and b.status = 'confirmed'),
    'from_app', count(*) filter (where b.kind = 'booking' and b.status = 'confirmed' and b.source = 'app'),
    'hours', round(coalesce(sum(extract(epoch from (b.ends_at - b.starts_at)) / 3600) filter (where b.status = 'confirmed'), 0)::numeric, 1),
    'revenue_cents', coalesce(sum(b.price_cents) filter (where b.kind = 'booking' and b.status = 'confirmed'), 0),
    'players', count(distinct b.created_by) filter (where b.kind = 'booking' and b.source = 'app' and b.status = 'confirmed'),
    'occupancy', case when v_open_hours > 0 then round((coalesce(sum(extract(epoch from (b.ends_at - b.starts_at)) / 3600) filter (where b.status = 'confirmed'), 0) / v_open_hours * 100)::numeric, 1) else null end,
    'by_hour', coalesce((
      select jsonb_object_agg(h, n) from (
        select extract(hour from (b2.starts_at at time zone v_tz))::int as h, count(*) as n
        from public.bookings b2
        where b2.organization_id = p_org and b2.status = 'confirmed' and b2.kind = 'booking' and b2.starts_at >= v_from and b2.starts_at < now()
        group by 1
      ) x
    ), '{}'::jsonb),
    'by_weekday', coalesce((
      select jsonb_object_agg(d, n) from (
        select extract(isodow from (b3.starts_at at time zone v_tz))::int as d, count(*) as n
        from public.bookings b3
        where b3.organization_id = p_org and b3.status = 'confirmed' and b3.kind = 'booking' and b3.starts_at >= v_from and b3.starts_at < now()
        group by 1
      ) y
    ), '{}'::jsonb),
    'upcoming', (select count(*) from public.bookings b4 where b4.organization_id = p_org and b4.status = 'confirmed' and b4.starts_at >= now()),
    'open_matches', (select count(*) from public.matches m where m.organization_id = p_org and m.status = 'open' and m.starts_at > now())
  )
  into v_result
  from public.bookings b
  where b.organization_id = p_org and b.starts_at >= v_from and b.starts_at < now();

  return v_result;
end;
$$;

-- Ficha de jugador: añade puntos de ranking y títulos ----------------------------------------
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
    'titles', (
      select count(*) from public.tournament_matches m
      join public.tournament_teams tt on tt.id = m.winner_team_id
      where m.phase = 'knockout' and m.status = 'played'
        and (tt.player1_id = p.id or tt.player2_id = p.id)
        and not exists (
          select 1 from public.tournament_matches n
          where n.category_id = m.category_id and n.phase = 'knockout' and n.round > m.round
        )
    ),
    'tournaments', (
      select count(distinct tt.tournament_id) from public.tournament_teams tt
      where tt.status = 'registered' and (tt.player1_id = p.id or tt.player2_id = p.id)
    ),
    'ranking_points', coalesce((
      select (x ->> 'value')::numeric from jsonb_array_elements(public.get_rankings('points', 500)) x
      where (x ->> 'user_id')::uuid = p.id
    ), 0),
    'partners', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', q.partner, 'name', private.player_name(q.partner), 'matches', q.n) order by q.n desc)
      from (
        select other.user_id as partner, count(*) as n
        from public.match_players me
        join public.match_players other on other.match_id = me.match_id and other.team = me.team and other.user_id <> me.user_id
        join public.matches m on m.id = me.match_id and m.status = 'played'
        where me.user_id = p.id
        group by other.user_id
        order by count(*) desc
        limit 3
      ) q
    ), '[]'::jsonb),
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

revoke execute on function public.join_americano(uuid), public.get_club_stats(uuid, integer) from public, anon;
grant execute on function public.join_americano(uuid), public.get_club_stats(uuid, integer) to authenticated;
grant execute on function public.get_americano(uuid), public.list_americanos(), public.get_rankings(text, integer) to anon, authenticated;
grant execute on function private.is_americano_organizer(uuid) to authenticated;
revoke execute on function private.americano_score_check() from public, anon, authenticated;
