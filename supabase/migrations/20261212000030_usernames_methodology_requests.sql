-- PLAYNEX · nombres de usuario, metodología del entrenador visible, solicitudes y tramos «no puedo jugar»
-- 1) Cada cuenta tiene un nombre de usuario único (se elige al registrarse o se genera solo).
--    Se usa para invitar jugadores (entrenador) y para apuntar a la pareja en un torneo, en vez del email.
-- 2) El entrenador pone nombre a su metodología; el jugador ve en su perfil Vision cuál se le aplica
--    y puede solicitar la de un entrenador escribiendo su nombre de usuario (el entrenador acepta).
-- 3) Tramos horarios de torneo: la pareja marca en cuáles NO puede jugar.
-- 4) Los alumnos solo cuentan cuando la invitación está aceptada (tareas y tutoriales).

-- 1) Nombre de usuario ---------------------------------------------------------------------------
alter table public.profiles add column username text
  check (username ~ '^[a-z0-9_.]{3,20}$');
create unique index profiles_username_key on public.profiles (username);

-- Genera un nombre de usuario libre a partir de un texto («José Antonio» → «joseantonio», «joseantonio2»…)
create or replace function private.make_username(p_base text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_try text;
  n integer := 0;
begin
  v_base := lower(translate(coalesce(p_base, ''), 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ', 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'));
  v_base := regexp_replace(v_base, '[^a-z0-9_.]', '', 'g');
  v_base := left(v_base, 15);
  if char_length(v_base) < 3 then v_base := 'jugador'; end if;
  v_try := v_base;
  while exists (select 1 from public.profiles where username = v_try) loop
    n := n + 1;
    v_try := v_base || n::text;
  end loop;
  return v_try;
end;
$$;
revoke execute on function private.make_username(text) from public, anon, authenticated;

-- Al crearse el perfil: el nombre elegido al registrarse (si está libre y es válido) o uno generado
create or replace function private.profiles_set_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wanted text;
begin
  if new.username is null then
    select lower(trim(raw_user_meta_data ->> 'username')) into v_wanted from auth.users where id = new.id;
    if v_wanted ~ '^[a-z0-9_.]{3,20}$' and not exists (select 1 from public.profiles where username = v_wanted) then
      new.username := v_wanted;
    else
      new.username := private.make_username(coalesce(nullif(v_wanted, ''), new.display_name, new.first_name));
    end if;
  end if;
  return new;
end;
$$;
create trigger profiles_set_username before insert on public.profiles
  for each row execute function private.profiles_set_username();

-- Los que ya existen reciben uno generado (pueden cambiarlo en «Mi cuenta»)
do $$
declare r record;
begin
  for r in select id, display_name, first_name from public.profiles where username is null order by created_at loop
    update public.profiles set username = private.make_username(coalesce(r.display_name, r.first_name)) where id = r.id;
  end loop;
end;
$$;
alter table public.profiles alter column username set not null;

-- Busca una cuenta por nombre de usuario («@carla» o «carla»)
create or replace function private.user_by_username(p_username text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.profiles where username = lower(ltrim(trim(coalesce(p_username, '')), '@'));
$$;
revoke execute on function private.user_by_username(text) from public, anon;
grant execute on function private.user_by_username(text) to authenticated, service_role;

-- 2) Metodología del entrenador: nombre visible y solicitudes ------------------------------------
create table public.vision_coach_methodologies (
  coach_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  sport_id uuid not null default private.default_sport_id() references public.sports (id),
  name text not null check (char_length(name) between 2 and 60),
  updated_at timestamptz not null default now()
);
alter table public.vision_coach_methodologies enable row level security;
create policy "vision_coach_methodologies: la ve cualquier usuario" on public.vision_coach_methodologies for select to authenticated
  using (true);
create policy "vision_coach_methodologies: el entrenador la crea" on public.vision_coach_methodologies for insert to authenticated
  with check (coach_id = (select auth.uid()) and (select private.can_coach((select auth.uid()))));
create policy "vision_coach_methodologies: el entrenador la cambia" on public.vision_coach_methodologies for update to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
revoke all on public.vision_coach_methodologies from anon, authenticated;
grant select, insert, update on public.vision_coach_methodologies to authenticated;
grant all on public.vision_coach_methodologies to service_role;
create trigger vision_coach_methodologies_set_updated_at before update on public.vision_coach_methodologies
  for each row execute function private.set_updated_at();

-- Estados del vínculo: 'pending' (el entrenador invitó), 'requested' (el jugador lo pidió), 'active'
alter table public.vision_coach_links drop constraint if exists vision_coach_links_status_check;
alter table public.vision_coach_links add constraint vision_coach_links_status_check
  check (status in ('pending', 'requested', 'active'));

-- El entrenador invita por nombre de usuario (sigue admitiendo email)
create or replace function public.vision_invite_player(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  if not private.can_coach((select auth.uid())) then raise exception 'not_a_coach' using errcode = 'P0001'; end if;
  if position('@' in ltrim(trim(p_email), '@')) > 0 then
    select id into v_player from auth.users where lower(email) = lower(trim(p_email));
  else
    v_player := private.user_by_username(p_email);
  end if;
  if v_player is null or v_player = (select auth.uid()) then raise exception 'player_not_found' using errcode = 'P0001'; end if;
  insert into public.vision_coach_links (player_id, coach_id, status) values (v_player, (select auth.uid()), 'pending')
  on conflict (player_id, coach_id) do update
    set status = case when public.vision_coach_links.status = 'requested' then 'active' else public.vision_coach_links.status end;
  return v_player;
end;
$$;

-- El jugador solicita la metodología de un entrenador por su nombre de usuario
create or replace function public.vision_request_coach(p_username text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coach uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  v_coach := private.user_by_username(p_username);
  if v_coach is null or v_coach = (select auth.uid()) then raise exception 'coach_not_found' using errcode = 'P0001'; end if;
  if not private.can_coach(v_coach) then raise exception 'not_a_coach' using errcode = 'P0001'; end if;
  insert into public.vision_coach_links (player_id, coach_id, status) values ((select auth.uid()), v_coach, 'requested')
  on conflict (player_id, coach_id) do update
    set status = case when public.vision_coach_links.status = 'pending' then 'active' else public.vision_coach_links.status end;
  return v_coach;
end;
$$;
revoke execute on function public.vision_request_coach(text) from public, anon;
grant execute on function public.vision_request_coach(text) to authenticated;

-- El entrenador acepta o rechaza la solicitud de un jugador
create or replace function public.vision_respond_player(p_player_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  if p_accept then
    update public.vision_coach_links set status = 'active'
    where coach_id = (select auth.uid()) and player_id = p_player_id and status = 'requested';
  else
    delete from public.vision_coach_links
    where coach_id = (select auth.uid()) and player_id = p_player_id and status = 'requested';
  end if;
end;
$$;
revoke execute on function public.vision_respond_player(uuid, boolean) from public, anon;
grant execute on function public.vision_respond_player(uuid, boolean) to authenticated;

-- Con quién está vinculado el usuario, con nombre de usuario y nombre de la metodología
drop function public.vision_my_coaching();
create function public.vision_my_coaching()
returns table (
  player_id uuid, coach_id uuid, player_name text, coach_name text, status text, created_at timestamptz,
  player_username text, coach_username text, methodology_name text, custom_strokes integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.player_id, l.coach_id,
    coalesce(pp.display_name, 'Jugador'), coalesce(pc.display_name, 'Entrenador'), l.status, l.created_at,
    pp.username, pc.username, m.name,
    (select count(*)::int from public.vision_coach_stroke_guides g where g.coach_id = l.coach_id)
  from public.vision_coach_links l
  left join public.profiles pp on pp.id = l.player_id
  left join public.profiles pc on pc.id = l.coach_id
  left join public.vision_coach_methodologies m on m.coach_id = l.coach_id
  where l.player_id = (select auth.uid()) or l.coach_id = (select auth.uid())
  order by l.created_at desc;
$$;
revoke execute on function public.vision_my_coaching() from public, anon;
grant execute on function public.vision_my_coaching() to authenticated;

-- 3) Tramos horarios: la pareja marca en los que NO puede jugar ----------------------------------
-- Lo que había guardado («puede jugar») se convierte en lo contrario («no puede jugar»)
with teams as (select distinct team_id from public.tournament_team_slots),
complement as (
  select t.team_id, s.id as slot_id
  from teams t
  join public.tournament_teams tt on tt.id = t.team_id
  join public.tournament_categories c on c.id = tt.category_id
  join public.tournament_time_slots s on s.tournament_id = c.tournament_id
  where not exists (select 1 from public.tournament_team_slots x where x.team_id = t.team_id and x.slot_id = s.id)
),
cleared as (delete from public.tournament_team_slots returning 1)
insert into public.tournament_team_slots (team_id, slot_id)
select team_id, slot_id from complement;

comment on table public.tournament_team_slots is 'Tramos horarios en los que la pareja NO puede jugar';

drop function public.register_tournament_team_slots(uuid, text, uuid[]);

-- Inscripción: la pareja por nombre de usuario (o email) y los tramos en los que no podéis jugar
create or replace function public.register_tournament_team_v2(p_category_id uuid, p_partner text, p_unavailable_slot_ids uuid[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_tournament uuid;
  v_partner uuid;
  v_email text;
begin
  select tournament_id into v_tournament from public.tournament_categories where id = p_category_id;
  if v_tournament is null then raise exception 'not_found'; end if;
  if position('@' in ltrim(trim(p_partner), '@')) > 0 then
    v_email := lower(trim(p_partner));
  else
    v_partner := private.user_by_username(p_partner);
    if v_partner is null then raise exception 'partner_not_found'; end if;
    select email into v_email from auth.users where id = v_partner;
  end if;
  v_team := public.register_tournament_team(p_category_id, v_email);
  insert into public.tournament_team_slots (team_id, slot_id)
  select v_team, s.id from public.tournament_time_slots s
  where s.tournament_id = v_tournament and s.id = any (coalesce(p_unavailable_slot_ids, '{}'))
  on conflict do nothing;
  return v_team;
end;
$$;
revoke execute on function public.register_tournament_team_v2(uuid, text, uuid[]) from public, anon;
grant execute on function public.register_tournament_team_v2(uuid, text, uuid[]) to authenticated;

-- 4) Solo cuentan los alumnos con la invitación aceptada -----------------------------------------
create or replace function private.can_receive_team_task(p_org_id uuid, p_user_id uuid, p_coach_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organization_members where organization_id = p_org_id and user_id = p_user_id)
      or exists (select 1 from public.vision_coach_links where coach_id = p_coach_id and player_id = p_user_id and status = 'active');
$$;

create or replace function public.team_task_recipients(p_org_id uuid)
returns table (user_id uuid, name text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id, private.player_name(r.user_id) || coalesce(' · @' || (select p.username from public.profiles p where p.id = r.user_id), ''), min(r.source)
  from (
    select m.user_id, 'member' as source from public.organization_members m where m.organization_id = p_org_id
    union all
    select l.player_id, 'student' from public.vision_coach_links l where l.coach_id = (select auth.uid()) and l.status = 'active'
  ) r
  where r.user_id <> (select auth.uid())
    and private.has_org_role(p_org_id, array['owner', 'manager', 'coach']::public.member_role[])
  group by r.user_id
  order by 2;
$$;

drop policy "vision_tutorials: los suyos o los de su entrenador" on public.vision_tutorials;
create policy "vision_tutorials: los suyos o los de su entrenador" on public.vision_tutorials for select to authenticated
  using (owner_id = (select auth.uid())
    or exists (select 1 from public.vision_coach_links l
      where l.coach_id = owner_id and l.player_id = (select auth.uid()) and l.status = 'active'));
drop policy "vision tutorials: ver los suyos o los de su entrenador" on storage.objects;
create policy "vision tutorials: ver los suyos o los de su entrenador" on storage.objects for select to authenticated
  using (bucket_id = 'vision-tutorials' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.vision_coach_links l
      where l.coach_id::text = (storage.foldername(name))[1] and l.player_id = (select auth.uid()) and l.status = 'active')));
