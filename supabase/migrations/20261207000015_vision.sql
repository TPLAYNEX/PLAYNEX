-- PLAYNEX · 0015 · PLAYNEX Vision: análisis de vídeo y entrenamiento personalizado
--
-- Diseño (docs/vision/): el esqueleto del jugador se calcula en su propio
-- móvil; aquí se guardan las métricas (cada una marcada como medida,
-- estimada o no evaluable), la evaluación según una versión concreta de la
-- metodología, y el plan de entrenamiento con su seguimiento.
-- El vídeo solo se guarda si el jugador lo decide (almacenamiento privado).

create type public.vision_metric_kind as enum ('measured', 'estimated', 'not_evaluable');
create type public.vision_methodology_status as enum ('draft', 'active', 'archived');
create type public.vision_video_kind as enum ('training', 'match');
create type public.vision_camera_view as enum ('back', 'side', 'front', 'other');
create type public.vision_plan_status as enum ('active', 'completed', 'replaced');
create type public.vision_label_quality as enum ('correct', 'improvable', 'error');

-- ¿Puede gestionar la metodología, los ejercicios y el etiquetado? (equipo de la plataforma)
create or replace function private.is_vision_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_staff();
$$;

-- Perfil Vision (lo que no está ya en el perfil de PLAYNEX) ------------------------------
create table public.vision_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  experience_years numeric(4, 1) check (experience_years between 0 and 80),
  goals text[] not null default '{}' check (cardinality(goals) <= 8),
  sessions_per_week smallint not null default 2 check (sessions_per_week between 1 and 7),
  session_minutes smallint not null default 60 check (session_minutes between 15 and 240),
  updated_at timestamptz not null default now()
);

-- Metodología con versiones (configuración, no código) ------------------------------------
create table public.vision_methodologies (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id),
  version integer not null check (version > 0),
  name text not null check (char_length(name) between 2 and 120),
  status public.vision_methodology_status not null default 'draft',
  config jsonb not null,
  notes text check (char_length(notes) <= 4000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (sport_id, version)
);

-- Solo una versión activa por deporte
create unique index vision_methodologies_one_active on public.vision_methodologies (sport_id) where status = 'active';

-- Biblioteca de ejercicios ----------------------------------------------------------------------
create table public.vision_exercises (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id),
  code text not null unique check (code ~ '^[a-z0-9_]{2,60}$'),
  name text not null check (char_length(name) between 2 and 120),
  description text not null check (char_length(description) between 10 and 4000),
  targets text[] not null default '{}', -- códigos de indicadores que trabaja
  level_min numeric(3, 2) not null default 0 check (level_min between 0 and 7),
  level_max numeric(3, 2) not null default 7 check (level_max between 0 and 7),
  min_age smallint not null default 6 check (min_age between 4 and 99),
  equipment text check (char_length(equipment) <= 200),
  minutes smallint not null default 10 check (minutes between 2 and 120),
  difficulty smallint not null default 2 check (difficulty between 1 and 5),
  status public.vision_methodology_status not null default 'draft',
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (level_min <= level_max)
);

-- Vídeos y análisis -------------------------------------------------------------------------------
create table public.vision_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  sport_id uuid not null references public.sports (id),
  kind public.vision_video_kind not null default 'training',
  camera_view public.vision_camera_view not null default 'back',
  title text check (char_length(title) <= 120),
  storage_path text check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|mov|webm)$'),
  duration_seconds numeric(8, 2) check (duration_seconds >= 0),
  width integer,
  height integer,
  consent_others boolean not null default false,  -- tiene permiso de las demás personas que aparecen
  consent_training boolean not null default false, -- permite usarlo para entrenar modelos (aparte, revocable)
  created_at timestamptz not null default now()
);

create index vision_videos_user_idx on public.vision_videos (user_id, created_at desc);

create table public.vision_analyses (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.vision_videos (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  model text not null check (char_length(model) <= 120),          -- p. ej. mediapipe-pose-lite
  model_version text not null check (char_length(model_version) <= 40),
  algorithm_version text not null check (char_length(algorithm_version) <= 40),
  frames_analyzed integer not null check (frames_analyzed >= 0),
  frames_with_player integer not null check (frames_with_player >= 0),
  quality jsonb not null default '{}',     -- resultado del control de calidad
  calibration jsonb,                       -- esquinas de pista marcadas (si las hay)
  pose jsonb,                              -- esqueleto muestreado y comprimido
  created_at timestamptz not null default now()
);

create index vision_analyses_user_idx on public.vision_analyses (user_id, created_at desc);

create table public.vision_metrics (
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  code text not null check (code ~ '^[a-z0-9_]{2,60}$'),
  value numeric,
  unit text check (char_length(unit) <= 20),
  kind public.vision_metric_kind not null,
  confidence numeric(4, 3) not null default 0 check (confidence between 0 and 1),
  frames integer not null default 0 check (frames >= 0),
  note text check (char_length(note) <= 300),
  primary key (analysis_id, code),
  check (kind = 'not_evaluable' or value is not null)
);

create table public.vision_evaluations (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null unique references public.vision_analyses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  methodology_id uuid not null references public.vision_methodologies (id),
  overall numeric(4, 2) check (overall between 0 and 10),
  confidence numeric(4, 3) not null default 0 check (confidence between 0 and 1),
  areas jsonb not null default '[]',
  indicators jsonb not null default '[]',
  strengths jsonb not null default '[]',
  issues jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create index vision_evaluations_user_idx on public.vision_evaluations (user_id, created_at desc);

-- Plan de entrenamiento y seguimiento ---------------------------------------------------------------
create table public.vision_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  evaluation_id uuid references public.vision_evaluations (id) on delete set null,
  methodology_id uuid references public.vision_methodologies (id),
  status public.vision_plan_status not null default 'active',
  focus jsonb not null default '[]',      -- [{indicator, priority, current, target, decision, reason}]
  starts_on date not null default current_date,
  reevaluate_on date not null,
  reason text check (char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);

create unique index vision_plans_one_active on public.vision_plans (user_id) where status = 'active';

create table public.vision_plan_sessions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.vision_plans (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  week smallint not null check (week between 1 and 12),
  position smallint not null check (position between 1 and 7),
  exercises jsonb not null default '[]',  -- [{exercise_id, code, name, minutes}]
  done_at timestamptz,
  effort smallint check (effort between 1 and 10),
  feeling text check (char_length(feeling) <= 500),
  unique (plan_id, week, position)
);

-- Etiquetado experto (base para entrenar el reconocimiento de golpes) -----------------------------
create table public.vision_labels (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.vision_videos (id) on delete cascade,
  start_ms integer not null check (start_ms >= 0),
  end_ms integer not null,
  stroke text not null check (stroke ~ '^[a-z_]{2,40}$'),
  quality public.vision_label_quality not null,
  errors text[] not null default '{}',
  note text check (char_length(note) <= 500),
  labeled_by uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  check (end_ms > start_ms)
);

create index vision_labels_video_idx on public.vision_labels (video_id, start_ms);

-- Seguridad ---------------------------------------------------------------------------------------
alter table public.vision_profiles enable row level security;
alter table public.vision_methodologies enable row level security;
alter table public.vision_exercises enable row level security;
alter table public.vision_videos enable row level security;
alter table public.vision_analyses enable row level security;
alter table public.vision_metrics enable row level security;
alter table public.vision_evaluations enable row level security;
alter table public.vision_plans enable row level security;
alter table public.vision_plan_sessions enable row level security;
alter table public.vision_labels enable row level security;

-- Datos del propio jugador: cada uno los suyos; la plataforma puede verlos (soporte)
do $$
declare
  t text;
begin
  foreach t in array array['vision_videos', 'vision_analyses', 'vision_metrics', 'vision_evaluations', 'vision_plans', 'vision_plan_sessions'] loop
    execute format('create policy "%1$s: el propio jugador o soporte" on public.%1$I for select to authenticated using (user_id = (select auth.uid()) or (select private.is_vision_staff()))', t);
    execute format('create policy "%1$s: el propio jugador crea" on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: el propio jugador edita" on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: el propio jugador borra" on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end
$$;

create policy "vision profiles: el propio jugador" on public.vision_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "vision profiles: soporte lee" on public.vision_profiles for select to authenticated
  using ((select private.is_vision_staff()));

-- Metodología y ejercicios: todos leen lo activo; el equipo lo gestiona todo
create policy "vision methodologies: lectura" on public.vision_methodologies for select to authenticated
  using (status = 'active' or (select private.is_vision_staff()));
create policy "vision methodologies: gestión" on public.vision_methodologies for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
create policy "vision exercises: lectura" on public.vision_exercises for select to authenticated
  using (status = 'active' or (select private.is_vision_staff()));
create policy "vision exercises: gestión" on public.vision_exercises for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));

-- Etiquetado: solo el equipo y solo en vídeos con consentimiento para entrenar modelos
create policy "vision labels: equipo" on public.vision_labels for all to authenticated
  using ((select private.is_vision_staff()))
  with check (
    (select private.is_vision_staff())
    and labeled_by = (select auth.uid())
    and exists (select 1 from public.vision_videos v where v.id = video_id and v.consent_training and v.storage_path is not null)
  );

-- El análisis, sus métricas y su evaluación deben ser del mismo jugador que el vídeo
create or replace function private.vision_same_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if tg_table_name = 'vision_analyses' then
    select user_id into v_owner from public.vision_videos where id = new.video_id;
  elsif tg_table_name = 'vision_metrics' then
    select user_id into v_owner from public.vision_analyses where id = new.analysis_id;
  elsif tg_table_name = 'vision_evaluations' then
    select user_id into v_owner from public.vision_analyses where id = new.analysis_id;
  elsif tg_table_name = 'vision_plan_sessions' then
    select user_id into v_owner from public.vision_plans where id = new.plan_id;
  end if;
  if v_owner is distinct from new.user_id then
    raise exception 'owner_mismatch' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger vision_analyses_owner before insert or update on public.vision_analyses
  for each row execute function private.vision_same_owner();
create trigger vision_metrics_owner before insert or update on public.vision_metrics
  for each row execute function private.vision_same_owner();
create trigger vision_evaluations_owner before insert or update on public.vision_evaluations
  for each row execute function private.vision_same_owner();
create trigger vision_plan_sessions_owner before insert or update on public.vision_plan_sessions
  for each row execute function private.vision_same_owner();

-- Las cuentas suspendidas no crean análisis nuevos
create trigger vision_videos_block_suspended before insert on public.vision_videos
  for each row execute function private.block_suspended_actor();

-- Cambios en la metodología quedan en el registro de actividad
create trigger vision_methodologies_audit after insert or update on public.vision_methodologies
  for each row execute function private.audit_row_change('id');

-- Activar una versión de la metodología (archiva la anterior)
create or replace function public.vision_activate_methodology(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sport uuid;
begin
  if not private.is_vision_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select sport_id into v_sport from public.vision_methodologies where id = p_id;
  if v_sport is null then
    raise exception 'not_found';
  end if;
  update public.vision_methodologies set status = 'archived' where sport_id = v_sport and status = 'active';
  update public.vision_methodologies set status = 'active', activated_at = now() where id = p_id;
end;
$$;

revoke execute on function public.vision_activate_methodology(uuid) from public, anon;
grant execute on function public.vision_activate_methodology(uuid) to authenticated;
revoke execute on function private.vision_same_owner() from public, anon, authenticated;
grant execute on function private.is_vision_staff() to authenticated;

-- Almacenamiento privado de vídeos: carpeta = id del jugador ---------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vision-videos', 'vision-videos', false, 209715200, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

create policy "vision videos: subir a su carpeta" on storage.objects for insert to authenticated
  with check (bucket_id = 'vision-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "vision videos: ver los suyos o equipo" on storage.objects for select to authenticated
  using (bucket_id = 'vision-videos' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_vision_staff())));
create policy "vision videos: borrar los suyos" on storage.objects for delete to authenticated
  using (bucket_id = 'vision-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
