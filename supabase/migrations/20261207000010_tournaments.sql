-- PLAYNEX · 0010 · Torneos (fase 7)
--
-- Un club crea un torneo con categorías (rango de nivel, plazas, precio y
-- formato). Las parejas se inscriben, el club genera el cuadro (grupos +
-- fase final o eliminatoria directa), asigna pistas y horarios, y anota los
-- resultados: el ganador avanza solo en el cuadro.
--
-- El cuadro lo calcula packages/core (competitions/tournament.ts) y aquí se
-- valida y guarda.

create type public.tournament_status as enum ('draft', 'published', 'in_progress', 'finished', 'cancelled');
create type public.tournament_format as enum ('groups_knockout', 'knockout');
create type public.tournament_team_status as enum ('registered', 'withdrawn');
create type public.tournament_phase as enum ('group', 'knockout');
create type public.tournament_match_status as enum ('pending', 'played', 'bye');

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sport_id uuid not null references public.sports (id),
  name text not null check (char_length(name) between 3 and 120),
  description text check (char_length(description) <= 2000),
  starts_on date not null,
  ends_on date not null,
  registration_closes_at timestamptz,
  status public.tournament_status not null default 'draft',
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create index tournaments_org_idx on public.tournaments (organization_id, starts_on desc);
create index tournaments_public_idx on public.tournaments (starts_on) where status in ('published', 'in_progress');

create trigger tournaments_set_updated_at
  before update on public.tournaments
  for each row execute function private.set_updated_at();

create table public.tournament_categories (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  level_min numeric(3, 2) not null default 0 check (level_min between 0 and 7),
  level_max numeric(3, 2) not null default 7 check (level_max between 0 and 7),
  max_teams smallint not null default 16 check (max_teams between 2 and 128),
  entry_fee_cents integer not null default 0 check (entry_fee_cents >= 0),
  currency char(3) not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  format public.tournament_format not null default 'groups_knockout',
  group_size smallint not null default 4 check (group_size between 3 and 6),
  qualifiers_per_group smallint not null default 2 check (qualifiers_per_group between 1 and 4),
  draw_generated_at timestamptz,
  created_at timestamptz not null default now(),
  check (level_min <= level_max)
);

create index tournament_categories_tournament_idx on public.tournament_categories (tournament_id);

create table public.tournament_teams (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  player1_id uuid not null references auth.users (id) on delete cascade,
  player2_id uuid not null references auth.users (id) on delete cascade,
  status public.tournament_team_status not null default 'registered',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (player1_id <> player2_id)
);

create index tournament_teams_category_idx on public.tournament_teams (category_id);
create index tournament_teams_players_idx on public.tournament_teams (player1_id, player2_id);

create table public.tournament_matches (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.tournament_categories (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  phase public.tournament_phase not null,
  group_label text check (group_label ~ '^[A-Z]$'),
  round smallint not null check (round between 1 and 20),
  position smallint not null check (position between 0 and 127),
  team1_id uuid references public.tournament_teams (id) on delete set null,
  team2_id uuid references public.tournament_teams (id) on delete set null,
  team1_source text check (char_length(team1_source) <= 12),
  team2_source text check (char_length(team2_source) <= 12),
  court_id uuid references public.courts (id) on delete set null,
  scheduled_at timestamptz,
  sets jsonb,
  winner_team_id uuid references public.tournament_teams (id) on delete set null,
  status public.tournament_match_status not null default 'pending',
  updated_at timestamptz not null default now(),
  unique nulls not distinct (category_id, phase, group_label, round, position)
);

create index tournament_matches_category_idx on public.tournament_matches (category_id, phase, round, position);
create index tournament_matches_schedule_idx on public.tournament_matches (tournament_id, scheduled_at);

create trigger tournament_matches_set_updated_at
  before update on public.tournament_matches
  for each row execute function private.set_updated_at();

-- La categoría hereda el club de su torneo (no se puede colgar de otro club)
create or replace function private.tournament_category_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select organization_id into new.organization_id from public.tournaments where id = new.tournament_id;
  return new;
end;
$$;

create trigger tournament_categories_org
  before insert or update of tournament_id on public.tournament_categories
  for each row execute function private.tournament_category_org();

-- ¿Puede esta persona ver el torneo? Publicado en un club público, o del equipo del club.
create or replace function private.can_read_tournament(p_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tournaments t
    where t.id = p_tournament_id
      and ((t.status <> 'draft' and private.is_org_public(t.organization_id)) or private.is_org_staff(t.organization_id))
  );
$$;

alter table public.tournaments enable row level security;
alter table public.tournament_categories enable row level security;
alter table public.tournament_teams enable row level security;
alter table public.tournament_matches enable row level security;

create policy "tournaments: públicos o del equipo del club"
  on public.tournaments for select to anon, authenticated
  using ((status <> 'draft' and (select private.is_org_public(organization_id))) or (select private.is_org_staff(organization_id)));
create policy "tournaments: el club crea"
  on public.tournaments for insert to authenticated
  with check ((select private.can_manage_club(organization_id)));
create policy "tournaments: el club edita"
  on public.tournaments for update to authenticated
  using ((select private.can_manage_club(organization_id)))
  with check ((select private.can_manage_club(organization_id)));
create policy "tournaments: el club elimina"
  on public.tournaments for delete to authenticated
  using ((select private.can_manage_club(organization_id)));

create policy "tournament categories: como su torneo"
  on public.tournament_categories for select to anon, authenticated
  using ((select private.can_read_tournament(tournament_id)));
create policy "tournament categories: el club crea"
  on public.tournament_categories for insert to authenticated
  with check ((select private.can_manage_club((select organization_id from public.tournaments where id = tournament_id))));
create policy "tournament categories: el club edita"
  on public.tournament_categories for update to authenticated
  using ((select private.can_manage_club(organization_id)))
  with check ((select private.can_manage_club(organization_id)));
create policy "tournament categories: el club elimina"
  on public.tournament_categories for delete to authenticated
  using ((select private.can_manage_club(organization_id)));

create policy "tournament teams: como su torneo"
  on public.tournament_teams for select to anon, authenticated
  using ((select private.can_read_tournament(tournament_id)));
create policy "tournament matches: como su torneo"
  on public.tournament_matches for select to anon, authenticated
  using ((select private.can_read_tournament(tournament_id)));

-- Equipos y partidos solo se escriben con las funciones de abajo
revoke insert, update, delete on public.tournament_teams, public.tournament_matches from anon, authenticated;

-- Inscripción de una pareja ------------------------------------------------------
create or replace function public.register_tournament_team(p_category_id uuid, p_partner_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_cat record;
  v_t record;
  v_partner uuid;
  v_id uuid;
  v_l1 numeric;
  v_l2 numeric;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into v_cat from public.tournament_categories where id = p_category_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  select * into v_t from public.tournaments where id = v_cat.tournament_id;
  if v_t.status <> 'published' or v_cat.draw_generated_at is not null
     or (v_t.registration_closes_at is not null and v_t.registration_closes_at <= now()) then
    raise exception 'registration_closed';
  end if;

  select id into v_partner from auth.users where lower(email) = lower(trim(p_partner_email));
  if v_partner is null then
    raise exception 'partner_not_found';
  end if;
  if v_partner = uid then
    raise exception 'partner_is_you';
  end if;

  if exists (
    select 1 from public.tournament_teams
    where category_id = p_category_id and status = 'registered'
      and (player1_id in (uid, v_partner) or player2_id in (uid, v_partner))
  ) then
    raise exception 'already_registered';
  end if;

  v_l1 := private.player_level(uid, v_t.sport_id);
  v_l2 := private.player_level(v_partner, v_t.sport_id);
  if v_l1 is null then
    raise exception 'no_level';
  end if;
  if v_l2 is null then
    raise exception 'partner_no_level';
  end if;
  if least(v_l1, v_l2) < v_cat.level_min or greatest(v_l1, v_l2) > v_cat.level_max then
    raise exception 'level_out_of_range';
  end if;

  if (select count(*) from public.tournament_teams where category_id = p_category_id and status = 'registered') >= v_cat.max_teams then
    raise exception 'category_full';
  end if;

  insert into public.tournament_teams (category_id, tournament_id, organization_id, player1_id, player2_id, created_by)
  values (p_category_id, v_t.id, v_t.organization_id, uid, v_partner, uid)
  returning id into v_id;
  return v_id;
end;
$$;

-- Baja de una pareja (sus jugadores o el club), antes de generar el cuadro
create or replace function public.withdraw_tournament_team(p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_team record;
begin
  select * into v_team from public.tournament_teams where id = p_team_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if uid not in (v_team.player1_id, v_team.player2_id) and not private.can_manage_club(v_team.organization_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (select draw_generated_at from public.tournament_categories where id = v_team.category_id) is not null then
    raise exception 'draw_generated';
  end if;
  update public.tournament_teams set status = 'withdrawn' where id = p_team_id;
end;
$$;

-- Guardar el cuadro generado ---------------------------------------------------------
create or replace function public.save_tournament_draw(p_category_id uuid, p_matches jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cat record;
  m jsonb;
  n integer := 0;
begin
  select * into v_cat from public.tournament_categories where id = p_category_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if not private.can_manage_club(v_cat.organization_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.tournament_matches where category_id = p_category_id and status = 'played') then
    raise exception 'results_exist';
  end if;
  if jsonb_typeof(p_matches) <> 'array' or jsonb_array_length(p_matches) = 0 then
    raise exception 'invalid_draw';
  end if;
  -- Todos los equipos del cuadro deben estar inscritos en esta categoría
  if exists (
    select 1
    from jsonb_array_elements(p_matches) x,
         lateral (values (x.value ->> 'team1_id'), (x.value ->> 'team2_id')) t(team)
    where t.team is not null
      and not exists (
        select 1 from public.tournament_teams tt
        where tt.id = t.team::uuid and tt.category_id = p_category_id and tt.status = 'registered'
      )
  ) then
    raise exception 'invalid_draw';
  end if;

  delete from public.tournament_matches where category_id = p_category_id;

  for m in select value from jsonb_array_elements(p_matches) loop
    insert into public.tournament_matches (
      category_id, tournament_id, organization_id, phase, group_label, round, position,
      team1_id, team2_id, team1_source, team2_source, status
    ) values (
      p_category_id, v_cat.tournament_id, v_cat.organization_id,
      (m ->> 'phase')::public.tournament_phase, m ->> 'group_label',
      (m ->> 'round')::smallint, (m ->> 'position')::smallint,
      (m ->> 'team1_id')::uuid, (m ->> 'team2_id')::uuid,
      m ->> 'team1_source', m ->> 'team2_source',
      coalesce(m ->> 'status', 'pending')::public.tournament_match_status
    );
    n := n + 1;
  end loop;

  update public.tournament_categories set draw_generated_at = now() where id = p_category_id;
  return n;
end;
$$;

-- Lleva al ganador (o al que pasa por bye) a su plaza en la ronda siguiente
create or replace function private.advance_tournament_winner(p_match_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m record;
  v_next record;
  v_side smallint;
begin
  select * into v_m from public.tournament_matches where id = p_match_id;
  if v_m.phase <> 'knockout' then
    return;
  end if;
  select * into v_next from public.tournament_matches
  where category_id = v_m.category_id and phase = 'knockout' and round = v_m.round + 1 and position = v_m.position / 2
  for update;
  if not found then
    return;
  end if;
  v_side := case when v_m.position % 2 = 0 then 1 else 2 end;
  if v_next.status = 'played'
     and (case when v_side = 1 then v_next.team1_id else v_next.team2_id end) is distinct from p_team_id then
    raise exception 'next_match_played';
  end if;
  if v_side = 1 then
    update public.tournament_matches set team1_id = p_team_id where id = v_next.id;
  else
    update public.tournament_matches set team2_id = p_team_id where id = v_next.id;
  end if;
end;
$$;

-- Resultado de un partido del torneo (equipo del club) --------------------------------
create or replace function public.record_tournament_result(p_match_id uuid, p_sets jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m record;
  v_w smallint;
  v_winner uuid;
begin
  select * into v_m from public.tournament_matches where id = p_match_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if not private.is_org_staff(v_m.organization_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_m.team1_id is null or v_m.team2_id is null or v_m.status = 'bye' then
    raise exception 'teams_not_set';
  end if;
  v_w := private.match_winner(p_sets);
  if v_w is null then
    raise exception 'invalid_score';
  end if;
  v_winner := case when v_w = 1 then v_m.team1_id else v_m.team2_id end;

  perform private.advance_tournament_winner(p_match_id, v_winner);

  update public.tournament_matches
  set sets = p_sets, winner_team_id = v_winner, status = 'played'
  where id = p_match_id;

  update public.tournaments set status = 'in_progress'
  where id = v_m.tournament_id and status = 'published';
end;
$$;

-- Pasar a la fase final a los clasificados de cada grupo ---------------------------------
-- p_slots: [{"source": "A1", "team_id": "…"}, …]
create or replace function public.fill_tournament_knockout(p_category_id uuid, p_slots jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cat record;
  s jsonb;
  r record;
begin
  select * into v_cat from public.tournament_categories where id = p_category_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if not private.can_manage_club(v_cat.organization_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.tournament_matches where category_id = p_category_id and phase = 'knockout' and status = 'played') then
    raise exception 'results_exist';
  end if;

  for s in select value from jsonb_array_elements(p_slots) loop
    if not exists (
      select 1 from public.tournament_teams
      where id = (s ->> 'team_id')::uuid and category_id = p_category_id and status = 'registered'
    ) then
      raise exception 'invalid_draw';
    end if;
    update public.tournament_matches set team1_id = (s ->> 'team_id')::uuid
    where category_id = p_category_id and phase = 'knockout' and team1_source = s ->> 'source';
    update public.tournament_matches set team2_id = (s ->> 'team_id')::uuid
    where category_id = p_category_id and phase = 'knockout' and team2_source = s ->> 'source';
  end loop;

  -- Los que pasan por bye avanzan a la ronda 2
  for r in
    select id, coalesce(team1_id, team2_id) as team
    from public.tournament_matches
    where category_id = p_category_id and phase = 'knockout' and round = 1 and status = 'bye'
      and coalesce(team1_id, team2_id) is not null
  loop
    perform private.advance_tournament_winner(r.id, r.team);
  end loop;
end;
$$;

-- Pistas y horarios -------------------------------------------------------------------------
-- p_items: [{"id": "…", "court_id": "…" | null, "scheduled_at": "…" | null}, …]
create or replace function public.schedule_tournament_matches(p_tournament_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t record;
  i jsonb;
  n integer := 0;
begin
  select * into v_t from public.tournaments where id = p_tournament_id;
  if not found then
    raise exception 'not_found';
  end if;
  if not private.can_manage_club(v_t.organization_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for i in select value from jsonb_array_elements(p_items) loop
    if i ->> 'court_id' is not null
       and not exists (select 1 from public.courts where id = (i ->> 'court_id')::uuid and organization_id = v_t.organization_id) then
      raise exception 'court_unavailable';
    end if;
    update public.tournament_matches
    set court_id = (i ->> 'court_id')::uuid, scheduled_at = (i ->> 'scheduled_at')::timestamptz
    where id = (i ->> 'id')::uuid and tournament_id = p_tournament_id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Lectura completa de un torneo para la web ------------------------------------------------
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
    'organization_id', o.id,
    'club_name', o.name,
    'club_slug', o.slug,
    'time_zone', o.time_zone,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'level_min', c.level_min, 'level_max', c.level_max,
        'max_teams', c.max_teams, 'entry_fee_cents', c.entry_fee_cents, 'currency', c.currency,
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

-- Torneos publicados que aún no han terminado (para el listado público)
create or replace function public.list_tournaments()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x ->> 'starts_on'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', t.id, 'name', t.name, 'starts_on', t.starts_on, 'ends_on', t.ends_on, 'status', t.status,
      'registration_closes_at', t.registration_closes_at,
      'club_name', o.name, 'club_slug', o.slug,
      'city', (select v.city from public.venues v where v.organization_id = o.id order by v.created_at limit 1),
      'categories', (select count(*) from public.tournament_categories c where c.tournament_id = t.id),
      'teams', (select count(*) from public.tournament_teams tt where tt.tournament_id = t.id and tt.status = 'registered')
    ) as x
    from public.tournaments t
    join public.organizations o on o.id = t.organization_id
    where t.status in ('published', 'in_progress')
      and t.ends_on >= current_date - 1
      and private.is_org_public(o.id)
    order by t.starts_on
    limit 100
  ) s;
$$;

revoke execute on function
  public.register_tournament_team(uuid, text),
  public.withdraw_tournament_team(uuid),
  public.save_tournament_draw(uuid, jsonb),
  public.record_tournament_result(uuid, jsonb),
  public.fill_tournament_knockout(uuid, jsonb),
  public.schedule_tournament_matches(uuid, jsonb)
from public, anon;

grant execute on function
  public.register_tournament_team(uuid, text),
  public.withdraw_tournament_team(uuid),
  public.save_tournament_draw(uuid, jsonb),
  public.record_tournament_result(uuid, jsonb),
  public.fill_tournament_knockout(uuid, jsonb),
  public.schedule_tournament_matches(uuid, jsonb)
to authenticated;

-- Lectura pública (como la página de un club)
grant execute on function public.get_tournament(uuid), public.list_tournaments() to anon, authenticated;

revoke execute on function private.advance_tournament_winner(uuid, uuid), private.tournament_category_org()
from public, anon, authenticated;
grant execute on function private.can_read_tournament(uuid) to anon, authenticated;
