-- PLAYNEX Vision · Área entrenador
-- 1) El entrenador/club invita al jugador por email; el jugador acepta (o rechaza) desde Vision.
--    Solo con la invitación aceptada el entrenador ve su evaluación y personaliza su metodología.
-- 2) Metodología personalizada POR GOLPE: el entrenador cambia los puntos clave (pasos y posición
--    biomecánica) de los golpes que quiera para ese jugador. Los que no cambia siguen la metodología base.
-- 3) La toma de lado pasa a ser la obligatoria en todos los golpes; de espaldas y de frente, opcionales.
-- 4) Análisis segundo a segundo del vídeo (línea de tiempo) y número de golpes encontrados.

-- 1) Invitaciones --------------------------------------------------------------------------------
alter table public.vision_coach_links
  add column status text not null default 'active' check (status in ('pending', 'active'));

create or replace function private.is_linked_coach(p_player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.vision_coach_links
    where player_id = p_player_id and coach_id = (select auth.uid()) and status = 'active'
  ) and private.can_coach((select auth.uid()));
$$;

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
  select id into v_player from auth.users where lower(email) = lower(trim(p_email));
  if v_player is null or v_player = (select auth.uid()) then raise exception 'player_not_found' using errcode = 'P0001'; end if;
  insert into public.vision_coach_links (player_id, coach_id, status) values (v_player, (select auth.uid()), 'pending')
  on conflict do nothing;
  return v_player;
end;
$$;
revoke execute on function public.vision_invite_player(text) from public, anon;
grant execute on function public.vision_invite_player(text) to authenticated;

create or replace function public.vision_respond_coach(p_coach_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  if p_accept then
    update public.vision_coach_links set status = 'active'
    where player_id = (select auth.uid()) and coach_id = p_coach_id;
  else
    delete from public.vision_coach_links where player_id = (select auth.uid()) and coach_id = p_coach_id;
  end if;
end;
$$;
revoke execute on function public.vision_respond_coach(uuid, boolean) from public, anon;
grant execute on function public.vision_respond_coach(uuid, boolean) to authenticated;

drop function public.vision_my_coaching();
create function public.vision_my_coaching()
returns table (player_id uuid, coach_id uuid, player_name text, coach_name text, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.player_id, l.coach_id,
    coalesce(pp.display_name, 'Jugador'), coalesce(pc.display_name, 'Entrenador'), l.status, l.created_at
  from public.vision_coach_links l
  left join public.profiles pp on pp.id = l.player_id
  left join public.profiles pc on pc.id = l.coach_id
  where l.player_id = (select auth.uid()) or l.coach_id = (select auth.uid())
  order by l.created_at desc;
$$;
revoke execute on function public.vision_my_coaching() from public, anon;
grant execute on function public.vision_my_coaching() to authenticated;

-- 2) Metodología personalizada por golpe ---------------------------------------------------------
create table public.vision_player_stroke_guides (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  stroke text not null check (stroke ~ '^[a-z0-9_]{2,40}$'),
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  positions jsonb not null check (jsonb_typeof(positions) = 'array'),
  updated_at timestamptz not null default now(),
  unique (player_id, stroke)
);
alter table public.vision_player_stroke_guides enable row level security;
create policy "vision_player_stroke_guides: ver" on public.vision_player_stroke_guides for select to authenticated
  using (player_id = (select auth.uid()) or (select private.is_linked_coach(player_id)) or (select private.is_vision_staff()));
create policy "vision_player_stroke_guides: entrenador crea" on public.vision_player_stroke_guides for insert to authenticated
  with check (coach_id = (select auth.uid()) and (select private.is_linked_coach(player_id)));
create policy "vision_player_stroke_guides: entrenador edita" on public.vision_player_stroke_guides for update to authenticated
  using ((select private.is_linked_coach(player_id))) with check (coach_id = (select auth.uid()) and (select private.is_linked_coach(player_id)));
create policy "vision_player_stroke_guides: entrenador borra" on public.vision_player_stroke_guides for delete to authenticated
  using ((select private.is_linked_coach(player_id)));
grant select, insert, update, delete on public.vision_player_stroke_guides to authenticated, service_role;
create trigger vision_player_stroke_guides_set_updated_at before update on public.vision_player_stroke_guides
  for each row execute function private.set_updated_at();

-- 3) Toma de lado obligatoria en todos los golpes -----------------------------------------------
update public.vision_stroke_guides
  set required_view = 'side', optional_views = array['back', 'front']::public.vision_camera_view[];

-- 4) Segundo a segundo ---------------------------------------------------------------------------
alter table public.vision_analyses
  add column timeline jsonb check (timeline is null or jsonb_typeof(timeline) = 'array'),
  add column hits integer check (hits >= 0);
