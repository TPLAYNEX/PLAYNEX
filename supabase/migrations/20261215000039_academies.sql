-- Mi academia: academias de pádel con sus entrenadores y jugadores, entrenamientos que se envían a
-- cada miembro y observaciones de cada jugador (para que la IA proponga qué entrenar).
--
-- Los miembros se añaden por el email de su cuenta de PLAYNEX (solo usuarios registrados) y quedan
-- «pendientes» hasta que aceptan: hasta entonces la academia no ve nada de sus evaluaciones.

-- Avisos: nuevo tipo «academy»
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('tournament', 'task', 'academy'));

create table public.academies (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  owner_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.academies enable row level security;

create table public.academy_members (
  academy_id uuid not null references public.academies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'coach', 'player')),
  status text not null default 'pending' check (status in ('pending', 'active')),
  invited_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (academy_id, user_id)
);
create index academy_members_user_idx on public.academy_members (user_id);
alter table public.academy_members enable row level security;

-- Permisos ------------------------------------------------------------------------------------------
-- Papel activo del usuario en la academia (owner, coach, player) o null
create or replace function private.academy_role(p_academy uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.academy_members m
  where m.academy_id = p_academy and m.user_id = (select auth.uid()) and m.status = 'active';
$$;

-- Equipo técnico de la academia: propietario o entrenador
create or replace function private.is_academy_staff(p_academy uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.academy_role(p_academy) in ('owner', 'coach'), false);
$$;

-- ¿El jugador es miembro activo de alguna academia donde el usuario es equipo técnico?
create or replace function private.is_academy_coach_of(p_player uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.academy_members p
    join public.academy_members s on s.academy_id = p.academy_id
    where p.user_id = p_player and p.status = 'active' and p.role = 'player'
      and s.user_id = (select auth.uid()) and s.status = 'active' and s.role in ('owner', 'coach')
  );
$$;

create policy "academies: ver si eres miembro o invitado" on public.academies for select to authenticated
  using (owner_id = (select auth.uid()) or exists (select 1 from public.academy_members m where m.academy_id = id and m.user_id = (select auth.uid())));
create policy "academies: crear la tuya" on public.academies for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "academies: el propietario la edita" on public.academies for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "academies: el propietario la borra" on public.academies for delete to authenticated
  using (owner_id = (select auth.uid()));

-- El propietario queda como miembro activo al crearla
create or replace function private.academy_add_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.academy_members (academy_id, user_id, role, status, invited_by)
  values (new.id, new.owner_id, 'owner', 'active', new.owner_id);
  return new;
end;
$$;
create trigger academies_add_owner after insert on public.academies
  for each row execute function private.academy_add_owner();

create policy "academy_members: el equipo ve a todos y cada uno se ve a sí mismo" on public.academy_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_academy_staff(academy_id)));
-- Altas solo con academy_invite (busca la cuenta por email). Bajas: el equipo (no al propietario) o uno mismo.
create policy "academy_members: bajas" on public.academy_members for delete to authenticated
  using (
    role <> 'owner'
    and (user_id = (select auth.uid()) or (select private.is_academy_staff(academy_id)))
  );

-- Invitar por email (solo cuentas registradas). Los entrenadores solo los invita el propietario.
create or replace function public.academy_invite(p_academy uuid, p_email text, p_role text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text;
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  if p_role not in ('coach', 'player') then raise exception 'bad_role' using errcode = 'P0001'; end if;
  if not private.is_academy_staff(p_academy) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role = 'coach' and private.academy_role(p_academy) <> 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from public.academy_members where academy_id = p_academy and user_id = v_user) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  insert into public.academy_members (academy_id, user_id, role, status) values (p_academy, v_user, p_role, 'pending');
  select name into v_name from public.academies where id = p_academy;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  values (v_user, 'academy', 'Invitación de ' || v_name, 'Te han invitado a la academia ' || v_name || '. Entra en Mi academia para aceptarla.', '/academy', 'academy-invite-' || p_academy)
  on conflict (user_id, dedupe_key) do nothing;
  return v_user;
end;
$$;
revoke execute on function public.academy_invite(uuid, text, text) from public, anon;
grant execute on function public.academy_invite(uuid, text, text) to authenticated;

-- El invitado acepta (pasa a activo) o rechaza (se borra la invitación)
create or replace function public.academy_respond(p_academy uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  if p_accept then
    update public.academy_members set status = 'active'
    where academy_id = p_academy and user_id = (select auth.uid()) and status = 'pending';
  else
    delete from public.academy_members
    where academy_id = p_academy and user_id = (select auth.uid()) and status = 'pending';
  end if;
end;
$$;
revoke execute on function public.academy_respond(uuid, boolean) from public, anon;
grant execute on function public.academy_respond(uuid, boolean) to authenticated;

-- Miembros con su nombre y email (solo para el equipo técnico; cada uno ve su propia fila)
create or replace function public.academy_roster(p_academy uuid)
returns table (user_id uuid, role text, status text, name text, email text, level numeric, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.role, m.status, coalesce(p.display_name, split_part(u.email, '@', 1)), u.email::text, sp.level, m.created_at
  from public.academy_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  left join public.player_sport_profiles sp on sp.user_id = m.user_id and sp.sport_id = (select a.sport_id from public.academies a where a.id = p_academy)
  where m.academy_id = p_academy and private.is_academy_staff(p_academy)
  order by m.role, 4;
$$;
revoke execute on function public.academy_roster(uuid) from public, anon;
grant execute on function public.academy_roster(uuid) to authenticated;

-- Evaluaciones de un jugador que él ha incluido en su evaluación general (solo para su academia)
create or replace function public.academy_player_evaluations(p_academy uuid, p_player uuid)
returns table (analysis_id uuid, created_at timestamptz, stroke text, overall numeric, strengths jsonb, issues jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, e.created_at, v.stroke, e.overall, e.strengths, e.issues
  from public.vision_evaluations e
  join public.vision_analyses a on a.id = e.analysis_id
  join public.vision_videos v on v.id = a.video_id
  where e.user_id = p_player and v.in_global and v.take_primary
    and private.is_academy_staff(p_academy)
    and exists (select 1 from public.academy_members m
                where m.academy_id = p_academy and m.user_id = p_player and m.role = 'player' and m.status = 'active')
  order by e.created_at;
$$;
revoke execute on function public.academy_player_evaluations(uuid, uuid) from public, anon;
grant execute on function public.academy_player_evaluations(uuid, uuid) to authenticated;

-- Entrenamientos ------------------------------------------------------------------------------------
-- exercises: [{ "phase": warmup|activation|technical|tactical|dynamic,
--               "kind": attack|transition|defense|tactical|live_ball, "minutes": n, "text": "…" }]
create table public.academy_trainings (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies (id) on delete cascade,
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  title text not null check (char_length(trim(title)) between 2 and 160),
  notes text check (char_length(notes) <= 4000),
  exercises jsonb not null default '[]' check (jsonb_typeof(exercises) = 'array' and jsonb_array_length(exercises) <= 60),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index academy_trainings_academy_idx on public.academy_trainings (academy_id, created_at desc);
alter table public.academy_trainings enable row level security;

create table public.academy_training_assignments (
  training_id uuid not null references public.academy_trainings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  assigned_by uuid references auth.users (id) on delete set null default auth.uid(),
  assigned_at timestamptz not null default now(),
  primary key (training_id, user_id)
);
create index academy_training_assignments_user_idx on public.academy_training_assignments (user_id);
alter table public.academy_training_assignments enable row level security;

create or replace function private.academy_of_training(p_training uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select academy_id from public.academy_trainings where id = p_training;
$$;

create policy "academy_trainings: el equipo los ve y quien los recibe también" on public.academy_trainings for select to authenticated
  using (
    (select private.is_academy_staff(academy_id))
    or exists (select 1 from public.academy_training_assignments x where x.training_id = id and x.user_id = (select auth.uid()))
  );
create policy "academy_trainings: el equipo los crea" on public.academy_trainings for insert to authenticated
  with check ((select private.is_academy_staff(academy_id)) and created_by = (select auth.uid()));
create policy "academy_trainings: el equipo los edita" on public.academy_trainings for update to authenticated
  using ((select private.is_academy_staff(academy_id))) with check ((select private.is_academy_staff(academy_id)));
create policy "academy_trainings: el equipo los borra" on public.academy_trainings for delete to authenticated
  using ((select private.is_academy_staff(academy_id)));

create policy "academy_training_assignments: el equipo y el destinatario" on public.academy_training_assignments for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_academy_staff(private.academy_of_training(training_id))));
-- Solo se envía a miembros activos de la misma academia
create policy "academy_training_assignments: el equipo envía" on public.academy_training_assignments for insert to authenticated
  with check (
    (select private.is_academy_staff(private.academy_of_training(training_id)))
    and exists (select 1 from public.academy_members m
                where m.academy_id = private.academy_of_training(training_id) and m.user_id = academy_training_assignments.user_id and m.status = 'active')
  );
create policy "academy_training_assignments: el equipo retira" on public.academy_training_assignments for delete to authenticated
  using ((select private.is_academy_staff(private.academy_of_training(training_id))));

-- Aviso al recibir un entrenamiento
create or replace function private.academy_training_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  select t.title into v_title from public.academy_trainings t where t.id = new.training_id;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  values (new.user_id, 'academy', 'Nuevo entrenamiento', v_title, '/academy', 'academy-training-' || new.training_id)
  on conflict (user_id, dedupe_key) do nothing;
  return new;
end;
$$;
create trigger academy_training_assignments_notify after insert on public.academy_training_assignments
  for each row execute function private.academy_training_notify();

-- Observaciones del jugador (solo el equipo técnico) y la última propuesta de la IA ---------------------
create table public.academy_player_notes (
  academy_id uuid not null references public.academies (id) on delete cascade,
  player_id uuid not null references auth.users (id) on delete cascade,
  notes text not null default '' check (char_length(notes) <= 8000),
  ai_proposal text check (char_length(ai_proposal) <= 20000),
  ai_at timestamptz,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (academy_id, player_id)
);
alter table public.academy_player_notes enable row level security;

create policy "academy_player_notes: el equipo las ve" on public.academy_player_notes for select to authenticated
  using ((select private.is_academy_staff(academy_id)));
create policy "academy_player_notes: el equipo las escribe" on public.academy_player_notes for insert to authenticated
  with check (
    (select private.is_academy_staff(academy_id))
    and exists (select 1 from public.academy_members m where m.academy_id = academy_player_notes.academy_id and m.user_id = player_id and m.role = 'player' and m.status = 'active')
  );
create policy "academy_player_notes: el equipo las edita" on public.academy_player_notes for update to authenticated
  using ((select private.is_academy_staff(academy_id))) with check ((select private.is_academy_staff(academy_id)));
