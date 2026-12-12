-- PLAYNEX · tareas del equipo, gestión de torneos (tramos, imagen, avisos), avisos en la app y tutoriales
-- 1) Avisos dentro de la app (sin correo ni notificaciones push: son servicios de pago).
-- 2) «Equipo»: el entrenador del club envía tareas técnicas o tácticas a miembros del club o a sus alumnos.
-- 3) Torneos: tramos horarios que eligen las parejas al apuntarse, imagen opcional y avisos a los
--    jugadores del club o a los jugadores que han reservado en clubes a menos de 100 km.
-- 4) Tutoriales: vídeos por golpe, solo para perfiles de pago (Pro, entrenadores y clubes).

create or replace function private.default_sport_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.sports where code = 'padel';
$$;
revoke execute on function private.default_sport_id() from public, anon;
grant execute on function private.default_sport_id() to authenticated, service_role;

-- 1) Avisos ---------------------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('tournament', 'task')),
  title text not null check (char_length(title) between 1 and 160),
  body text check (char_length(body) <= 1000),
  link text check (link ~ '^/[A-Za-z0-9/_?=&.-]*$'),
  -- Evita avisar dos veces de lo mismo a la misma persona
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "notifications: las propias" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy "notifications: marcar como leídas" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;

-- 2) Tareas del equipo ----------------------------------------------------------------------------
create table public.team_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sport_id uuid not null default private.default_sport_id() references public.sports (id),
  coach_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  assignee_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('technical', 'tactical')),
  title text not null check (char_length(title) between 2 and 120),
  body text check (char_length(body) <= 2000),
  due_on date,
  status text not null default 'pending' check (status in ('pending', 'done')),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  check (coach_id <> assignee_id)
);
create index team_tasks_org_idx on public.team_tasks (organization_id, created_at desc);
create index team_tasks_assignee_idx on public.team_tasks (assignee_id, status);
alter table public.team_tasks enable row level security;
create policy "team_tasks: quien la envía, quien la recibe o la dirección del club" on public.team_tasks for select to authenticated
  using (
    coach_id = (select auth.uid()) or assignee_id = (select auth.uid())
    or (select private.has_org_role(organization_id, array['owner', 'manager']::public.member_role[]))
  );
create policy "team_tasks: el entrenador la borra" on public.team_tasks for delete to authenticated
  using (coach_id = (select auth.uid()));
revoke all on public.team_tasks from anon, authenticated;
grant select, delete on public.team_tasks to authenticated;
grant all on public.team_tasks to service_role;

-- ¿Puede esta persona recibir tareas de este club? Miembros del club o alumnos del entrenador.
create or replace function private.can_receive_team_task(p_org_id uuid, p_user_id uuid, p_coach_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organization_members where organization_id = p_org_id and user_id = p_user_id)
      or exists (select 1 from public.vision_coach_links where coach_id = p_coach_id and player_id = p_user_id);
$$;
revoke execute on function private.can_receive_team_task(uuid, uuid, uuid) from public, anon;

create or replace function public.send_team_task(
  p_org_id uuid, p_assignee_id uuid, p_kind text, p_title text, p_body text default null, p_due_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_id uuid;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.has_org_role(p_org_id, array['owner', 'manager', 'coach']::public.member_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_assignee_id = uid or not private.can_receive_team_task(p_org_id, p_assignee_id, uid) then
    raise exception 'invalid_assignee';
  end if;
  insert into public.team_tasks (organization_id, coach_id, assignee_id, kind, title, body, due_on)
  values (p_org_id, uid, p_assignee_id, p_kind, trim(p_title), nullif(trim(p_body), ''), p_due_on)
  returning id into v_id;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  values (p_assignee_id, 'task', trim(p_title), nullif(trim(p_body), ''), '/account/tasks', 'task:' || v_id);
  return v_id;
end;
$$;
revoke execute on function public.send_team_task(uuid, uuid, text, text, text, date) from public, anon;
grant execute on function public.send_team_task(uuid, uuid, text, text, text, date) to authenticated;

-- Quien la recibe la marca como hecha (o pendiente otra vez)
create or replace function public.set_team_task_done(p_task_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.team_tasks
  set status = case when p_done then 'done' else 'pending' end,
      done_at = case when p_done then now() end
  where id = p_task_id and assignee_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
end;
$$;
revoke execute on function public.set_team_task_done(uuid, boolean) from public, anon;
grant execute on function public.set_team_task_done(uuid, boolean) to authenticated;

-- Personas a las que el entrenador puede enviar tareas en este club
create or replace function public.team_task_recipients(p_org_id uuid)
returns table (user_id uuid, name text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id, private.player_name(r.user_id), min(r.source)
  from (
    select m.user_id, 'member' as source from public.organization_members m where m.organization_id = p_org_id
    union all
    select l.player_id, 'student' from public.vision_coach_links l where l.coach_id = (select auth.uid())
  ) r
  where r.user_id <> (select auth.uid())
    and private.has_org_role(p_org_id, array['owner', 'manager', 'coach']::public.member_role[])
  group by r.user_id
  order by 2;
$$;
revoke execute on function public.team_task_recipients(uuid) from public, anon;
grant execute on function public.team_task_recipients(uuid) to authenticated;

-- 3) Torneos: tramos horarios, imagen y avisos ---------------------------------------------------
alter table public.tournaments add column image_path text
  check (image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');

create table public.tournament_time_slots (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  label text check (char_length(label) <= 60),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index tournament_time_slots_idx on public.tournament_time_slots (tournament_id, starts_at);
create trigger tournament_time_slots_org
  before insert or update of tournament_id on public.tournament_time_slots
  for each row execute function private.tournament_category_org();
alter table public.tournament_time_slots enable row level security;
create policy "tournament_time_slots: ver si se ve el torneo" on public.tournament_time_slots for select
  using ((select private.can_read_tournament(tournament_id)));
create policy "tournament_time_slots: el club los crea" on public.tournament_time_slots for insert to authenticated
  with check ((select private.is_org_staff(
    (select t.organization_id from public.tournaments t where t.id = tournament_id))));
create policy "tournament_time_slots: el club los borra" on public.tournament_time_slots for delete to authenticated
  using ((select private.is_org_staff(organization_id)));
revoke all on public.tournament_time_slots from anon, authenticated;
grant select on public.tournament_time_slots to anon, authenticated;
grant insert, delete on public.tournament_time_slots to authenticated;
grant all on public.tournament_time_slots to service_role;

-- Tramos que la pareja puede jugar (los elige al apuntarse)
create table public.tournament_team_slots (
  team_id uuid not null references public.tournament_teams (id) on delete cascade,
  slot_id uuid not null references public.tournament_time_slots (id) on delete cascade,
  primary key (team_id, slot_id)
);
alter table public.tournament_team_slots enable row level security;
create policy "tournament_team_slots: la pareja o el club" on public.tournament_team_slots for select to authenticated
  using (exists (
    select 1 from public.tournament_teams tt
    where tt.id = team_id
      and (tt.player1_id = (select auth.uid()) or tt.player2_id = (select auth.uid()) or (select private.is_org_staff(tt.organization_id)))
  ));
revoke all on public.tournament_team_slots from anon, authenticated;
grant select on public.tournament_team_slots to authenticated;
grant all on public.tournament_team_slots to service_role;

-- Inscripción con tramos: si el torneo tiene tramos, la pareja elige al menos uno
create or replace function public.register_tournament_team_slots(p_category_id uuid, p_partner_email text, p_slot_ids uuid[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_tournament uuid;
  v_valid integer;
begin
  select tournament_id into v_tournament from public.tournament_categories where id = p_category_id;
  if v_tournament is null then raise exception 'not_found'; end if;
  if exists (select 1 from public.tournament_time_slots where tournament_id = v_tournament) then
    select count(*) into v_valid from public.tournament_time_slots
    where tournament_id = v_tournament and id = any (coalesce(p_slot_ids, '{}'));
    if v_valid = 0 then raise exception 'slots_required'; end if;
  end if;
  v_team := public.register_tournament_team(p_category_id, p_partner_email);
  insert into public.tournament_team_slots (team_id, slot_id)
  select v_team, s.id from public.tournament_time_slots s
  where s.tournament_id = v_tournament and s.id = any (coalesce(p_slot_ids, '{}'))
  on conflict do nothing;
  return v_team;
end;
$$;
revoke execute on function public.register_tournament_team_slots(uuid, text, uuid[]) from public, anon;
grant execute on function public.register_tournament_team_slots(uuid, text, uuid[]) to authenticated;

-- Imagen del torneo: carpeta del club, visible para todos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tournament-images', 'tournament-images', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "tournament images: el club sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'tournament-images' and (select private.is_org_staff(((storage.foldername(name))[1])::uuid)));
create policy "tournament images: el club borra" on storage.objects for delete to authenticated
  using (bucket_id = 'tournament-images' and (select private.is_org_staff(((storage.foldername(name))[1])::uuid)));

create or replace function public.set_tournament_image(p_tournament_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.tournaments where id = p_tournament_id;
  if v_org is null or not private.is_org_staff(v_org) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> v_org::text then raise exception 'invalid_path'; end if;
  update public.tournaments set image_path = p_path where id = p_tournament_id;
end;
$$;
revoke execute on function public.set_tournament_image(uuid, text) from public, anon;
grant execute on function public.set_tournament_image(uuid, text) to authenticated;

-- Distancia en km entre dos puntos (fórmula del haversine)
create or replace function private.km_between(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians((lat2 - lat1)::double precision) / 2), 2)
    + cos(radians(lat1::double precision)) * cos(radians(lat2::double precision))
      * power(sin(radians((lon2 - lon1)::double precision) / 2), 2)));
$$;

-- Avisar de un torneo publicado:
--   'club'   → miembros del club y jugadores que han reservado o jugado torneos en él
--   'nearby' → jugadores que han pagado reservas en clubes a menos de 100 km de alguna sede del club
-- Cada persona recibe el aviso de un torneo una sola vez. Devuelve cuántas personas lo reciben.
create or replace function public.notify_tournament(p_tournament_id uuid, p_audience text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t record;
  v_count integer;
begin
  select t.*, o.name as club_name into v_t
  from public.tournaments t join public.organizations o on o.id = t.organization_id
  where t.id = p_tournament_id;
  if not found or not private.is_org_staff(v_t.organization_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_t.status <> 'published' then raise exception 'not_published'; end if;
  if p_audience not in ('club', 'nearby') then raise exception 'invalid_audience'; end if;

  with people as (
    select m.user_id from public.organization_members m
    where p_audience = 'club' and m.organization_id = v_t.organization_id
    union
    select b.created_by from public.bookings b
    where p_audience = 'club' and b.organization_id = v_t.organization_id and b.created_by is not null
    union
    select x.p from public.tournament_teams tt cross join lateral (values (tt.player1_id), (tt.player2_id)) x(p)
    where p_audience = 'club' and tt.organization_id = v_t.organization_id
    union
    select b.created_by
    from public.bookings b
    join public.courts c on c.id = b.court_id
    join public.venues v on v.id = c.venue_id
    where p_audience = 'nearby' and b.created_by is not null and coalesce(b.price_cents, 0) > 0
      and v.latitude is not null and exists (
        select 1 from public.venues mine
        where mine.organization_id = v_t.organization_id and mine.latitude is not null
          and private.km_between(mine.latitude, mine.longitude, v.latitude, v.longitude) <= 100)
  ), inserted as (
    insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
    select p.user_id, 'tournament', v_t.name,
      v_t.club_name || ' · ' || to_char(v_t.starts_on, 'DD/MM/YYYY'),
      '/tournaments/' || v_t.id, 'tournament:' || v_t.id
    from people p
    where p.user_id is not null and p.user_id <> (select auth.uid())
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end;
$$;
revoke execute on function public.notify_tournament(uuid, text) from public, anon;
grant execute on function public.notify_tournament(uuid, text) to authenticated;

-- 4) Tutoriales -----------------------------------------------------------------------------------
create table public.vision_tutorials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  sport_id uuid not null default private.default_sport_id() references public.sports (id),
  stroke text not null check (stroke ~ '^[a-z_]{2,40}$'),
  title text not null check (char_length(title) between 2 and 120),
  video_path text not null check (video_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|mov|webm)$'),
  created_at timestamptz not null default now()
);
create index vision_tutorials_owner_idx on public.vision_tutorials (owner_id, stroke);
alter table public.vision_tutorials enable row level security;
-- Los ve quien los sube y, si es entrenador, sus alumnos vinculados
create policy "vision_tutorials: los suyos o los de su entrenador" on public.vision_tutorials for select to authenticated
  using (owner_id = (select auth.uid())
    or exists (select 1 from public.vision_coach_links l where l.coach_id = owner_id and l.player_id = (select auth.uid())));
create policy "vision_tutorials: solo perfiles de pago suben" on public.vision_tutorials for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.vision_unlimited((select auth.uid())))
    and split_part(video_path, '/', 1) = (select auth.uid())::text);
create policy "vision_tutorials: borrar los suyos" on public.vision_tutorials for delete to authenticated
  using (owner_id = (select auth.uid()));
revoke all on public.vision_tutorials from anon, authenticated;
grant select, insert, delete on public.vision_tutorials to authenticated;
grant all on public.vision_tutorials to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vision-tutorials', 'vision-tutorials', false, 209715200, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;
create policy "vision tutorials: subir a su carpeta (pago)" on storage.objects for insert to authenticated
  with check (bucket_id = 'vision-tutorials' and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.vision_unlimited((select auth.uid()))));
create policy "vision tutorials: ver los suyos o los de su entrenador" on storage.objects for select to authenticated
  using (bucket_id = 'vision-tutorials' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.vision_coach_links l
      where l.coach_id::text = (storage.foldername(name))[1] and l.player_id = (select auth.uid()))));
create policy "vision tutorials: borrar los suyos" on storage.objects for delete to authenticated
  using (bucket_id = 'vision-tutorials' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ¿Es una cuenta de club (equipo de alguna organización activa)? Para mostrar u ocultar el ranking.
create or replace function public.my_account_kind()
returns table (club_member boolean, paid boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from public.organization_members m join public.organizations o on o.id = m.organization_id
            where m.user_id = (select auth.uid()) and o.status = 'active'),
    private.vision_unlimited((select auth.uid()));
$$;
revoke execute on function public.my_account_kind() from public, anon;
grant execute on function public.my_account_kind() to authenticated;
