-- Torneos y ligas
-- 1) Cada competición es un torneo o una liga (para separarlas en «Competición» y poder filtrarlas).
-- 2) Categorías:
--    · el precio de inscripción es POR JUGADOR, con un precio opcional para la segunda inscripción
--      (cuando el mismo jugador se apunta a otra categoría del mismo torneo);
--    · el formato (eliminatoria directa, grupos o liga) se decide después, al hacer el cuadro;
--    · en grupos, el organizador elige cuántas parejas hay por grupo y cuántas pasan;
--    · máximo y mínimo de parejas, opcionales.

alter table public.tournaments add column kind text not null default 'tournament' check (kind in ('tournament', 'league'));
update public.tournaments t set kind = 'league'
  where exists (select 1 from public.tournament_categories c where c.tournament_id = t.id)
    and not exists (select 1 from public.tournament_categories c where c.tournament_id = t.id and c.format <> 'league');

alter table public.tournament_categories
  alter column format drop not null,
  alter column format drop default,
  alter column max_teams drop not null,
  alter column max_teams drop default,
  add column min_teams smallint check (min_teams between 2 and 128),
  add column second_entry_fee_cents integer check (second_entry_fee_cents >= 0),
  drop constraint if exists tournament_categories_group_size_check,
  drop constraint if exists tournament_categories_qualifiers_per_group_check,
  add constraint tournament_categories_group_size_check check (group_size between 2 and 16),
  add constraint tournament_categories_qualifiers_per_group_check check (qualifiers_per_group between 1 and 15 and qualifiers_per_group < group_size),
  add constraint tournament_categories_min_max_check check (min_teams is null or max_teams is null or min_teams <= max_teams);
comment on column public.tournament_categories.entry_fee_cents is 'Precio de inscripción por jugador (céntimos).';
comment on column public.tournament_categories.second_entry_fee_cents is 'Precio por jugador de una segunda inscripción en el mismo torneo (céntimos).';
comment on column public.tournament_categories.format is 'Formato elegido por el organizador al hacer el cuadro; nulo hasta entonces.';

create or replace function public.get_tournament(p_tournament_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'description', t.description,
    'starts_on', t.starts_on,
    'ends_on', t.ends_on,
    'registration_closes_at', t.registration_closes_at,
    'status', t.status,
    'kind', t.kind,
    'created_by', t.created_by,
    'organization_id', o.id,
    'club_name', o.name,
    'club_slug', o.slug,
    'time_zone', o.time_zone,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'level_min', c.level_min, 'level_max', c.level_max,
        'max_teams', c.max_teams, 'min_teams', c.min_teams,
        'entry_fee_cents', c.entry_fee_cents, 'second_entry_fee_cents', c.second_entry_fee_cents, 'currency', c.currency,
        'format', c.format, 'group_size', c.group_size, 'qualifiers_per_group', c.qualifiers_per_group,
        'draw_generated_at', c.draw_generated_at,
        'teams', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', tt.id,
            'player1_id', tt.player1_id, 'player2_id', tt.player2_id,
            'name', private.player_name(tt.player1_id) || ' / ' || private.player_name(tt.player2_id),
            'level', round((coalesce(private.player_level(tt.player1_id, t.sport_id), 0)
                          + coalesce(private.player_level(tt.player2_id, t.sport_id), 0)) / 2, 2),
            'created_at', tt.created_at
          ) order by tt.created_at)
          from public.tournament_teams tt
          where tt.category_id = c.id and tt.status = 'registered'
        ), '[]'::jsonb),
        'matches', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', m.id, 'phase', m.phase, 'group_label', m.group_label, 'round', m.round, 'position', m.position,
            'team1_id', m.team1_id, 'team2_id', m.team2_id, 'team1_source', m.team1_source, 'team2_source', m.team2_source,
            'court_id', m.court_id, 'court_name', ct.name, 'scheduled_at', m.scheduled_at,
            'sets', m.sets, 'winner_team_id', m.winner_team_id, 'status', m.status
          ) order by m.phase, m.group_label, m.round, m.position)
          from public.tournament_matches m
          left join public.courts ct on ct.id = m.court_id
          where m.category_id = c.id
        ), '[]'::jsonb)
      ) order by c.created_at)
      from public.tournament_categories c where c.tournament_id = t.id
    ), '[]'::jsonb)
  )
  from public.tournaments t
  join public.organizations o on o.id = t.organization_id
  where t.id = p_tournament_id and private.can_read_tournament(t.id);
$$;

drop function public.list_tournaments();
create or replace function public.list_tournaments(p_kind text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x ->> 'starts_on'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', t.id, 'name', t.name, 'kind', t.kind, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'status', t.status,
      'registration_open', t.status = 'published' and (t.registration_closes_at is null or t.registration_closes_at > now()),
      'min_fee_cents', (select min(c.entry_fee_cents) from public.tournament_categories c where c.tournament_id = t.id),
      'currency', (select c.currency from public.tournament_categories c where c.tournament_id = t.id limit 1),
      'registration_closes_at', t.registration_closes_at,
      'club_name', o.name, 'club_slug', o.slug,
      'city', (select v.city from public.venues v where v.organization_id = o.id order by v.created_at limit 1),
      'categories', (select count(*) from public.tournament_categories c where c.tournament_id = t.id),
      'teams', (select count(*) from public.tournament_teams tt where tt.tournament_id = t.id and tt.status = 'registered')
    ) as x
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
    where t.status in ('published', 'in_progress')
      and (p_kind is null or t.kind = p_kind)
      and t.ends_on >= current_date - 1
      and private.is_org_public(o.id)
    order by t.starts_on
    limit 100
  ) s;
$$;
revoke execute on function public.list_tournaments(text) from public;
grant execute on function public.list_tournaments(text) to anon, authenticated;
