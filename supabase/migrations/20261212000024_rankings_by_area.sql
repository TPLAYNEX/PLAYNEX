-- Ranking por ámbito: local (ciudad), provincial, autonómico y nacional.
-- La zona sale del perfil del jugador (ciudad, provincia y comunidad autónoma).
-- Puntos de los últimos 12 meses: torneos (100/60/36/20/10/5 según la ronda) + partidos
-- competitivos con resultado confirmado (3 por victoria, 1 por partido jugado).

alter table public.profiles
  add column city text check (char_length(city) between 2 and 80),
  add column province text check (char_length(province) between 2 and 80),
  add column region text check (char_length(region) between 2 and 80);

create or replace function private.norm_place(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(trim(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))), '');
$$;

create or replace function public.get_area_ranking(p_kind text default 'points', p_scope text default 'national', p_limit integer default 100)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select p.country_code, private.norm_place(p.city) as city, private.norm_place(p.province) as province,
      private.norm_place(p.region) as region
    from public.profiles p where p.id = (select auth.uid())
  ),
  padel as (select id from public.sports where code = 'padel'),
  -- Jugadores del ámbito elegido (sin datos del usuario: todo el mundo)
  area as (
    select p.id as user_id
    from public.profiles p
    left join me on true
    where p.suspended_at is null
      and case p_scope
        when 'local' then me.city is not null and private.norm_place(p.city) = me.city
        when 'province' then me.province is not null and private.norm_place(p.province) = me.province
        when 'region' then me.region is not null and private.norm_place(p.region) = me.region
        when 'national' then me.country_code is null or p.country_code is null or p.country_code = me.country_code
        else true
      end
  ),
  ko as (
    select category_id, max(round) as total from public.tournament_matches where phase = 'knockout' group by category_id
  ),
  stages as (
    select tt.player1_id, tt.player2_id,
      exists (
        select 1 from public.tournament_matches m join ko on ko.category_id = m.category_id
        where m.category_id = tt.category_id and m.phase = 'knockout' and m.round = ko.total and m.winner_team_id = tt.id
      ) as champion,
      (select max(m.round) from public.tournament_matches m
       where m.category_id = tt.category_id and m.phase = 'knockout' and m.status <> 'bye' and tt.id in (m.team1_id, m.team2_id)) as best_round,
      (select total from ko where ko.category_id = tt.category_id) as total,
      exists (select 1 from public.tournament_matches m
              where m.category_id = tt.category_id and m.status = 'played' and tt.id in (m.team1_id, m.team2_id)) as played
    from public.tournament_teams tt
    join public.tournaments t on t.id = tt.tournament_id
    where tt.status = 'registered' and t.status in ('in_progress', 'finished') and t.ends_on >= current_date - 365
  ),
  tournament_pts as (
    select u as user_id,
      case
        when champion then 100
        when best_round is not null and best_round = total then 60
        when best_round is not null and total - best_round = 1 then 36
        when best_round is not null and total - best_round = 2 then 20
        when best_round is not null and total - best_round = 3 then 10
        when played then 5
        else 0
      end as pts, 1 as events
    from stages, lateral (values (player1_id), (player2_id)) v(u)
  ),
  match_pts as (
    select mp.user_id, case when mp.team = r.winner_team then 3 else 1 end as pts, 1 as events
    from public.match_results r
    join public.matches m on m.id = r.match_id
    join public.match_players mp on mp.match_id = m.id
    where r.status = 'confirmed' and m.competitive and m.starts_at >= now() - interval '365 days'
  ),
  by_points as (
    select user_id, sum(pts)::numeric as value, sum(events)::integer as events
    from (select * from tournament_pts union all select * from match_pts) x
    group by user_id having sum(pts) > 0
  ),
  by_level as (
    select psp.user_id, psp.level::numeric as value, psp.matches_played as events
    from public.player_sport_profiles psp, padel
    where psp.sport_id = padel.id and psp.matches_played > 0
  ),
  chosen as (
    select c.* from (
      select * from by_points where p_kind = 'points'
      union all
      select * from by_level where p_kind = 'level'
    ) c join area a on a.user_id = c.user_id
  ),
  ranked as (
    select c.*, rank() over (order by c.value desc) as pos from chosen c
  )
  select jsonb_build_object(
    'scope', p_scope,
    'has_place', (select case p_scope when 'local' then city is not null when 'province' then province is not null
                    when 'region' then region is not null else true end from me),
    'me', (select jsonb_build_object('position', r.pos, 'value', r.value, 'count', r.events, 'total', (select count(*) from ranked))
           from ranked r where r.user_id = (select auth.uid())),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', r.pos, 'user_id', r.user_id, 'name', private.player_name(r.user_id), 'value', r.value, 'count', r.events
      ) order by r.pos)
      from (select * from ranked order by value desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) r
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.get_area_ranking(text, text, integer) from public;
grant execute on function public.get_area_ranking(text, text, integer) to anon, authenticated;
