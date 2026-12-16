-- GNOHUB · base de conocimiento permanente y AMPLIABLE para el análisis técnico y biomecánico.
-- Referencias principales: Volumen 01 (manual biomecánico) y Volumen 02 (guía de grabación). Aquí solo
-- va la ESTRUCTURA; el contenido se importa de forma privada desde el panel de administración.
-- Además:
--   · se borra el PDF que se subió antes a la memoria de la IA (a petición del propietario);
--   · tablas preparadas para ampliar: nuevas investigaciones, mediciones, correcciones de entrenadores,
--     rangos biomecánicos VALIDADOS con datos (hoy ninguno: no se usan rangos arbitrarios) y vídeos de
--     referencia de jugadores profesionales;
--   · columnas para el detector usado (MediaPipe hoy; MMPose/RTMPose, MotionBERT…) y el seguimiento de pala.

-- 1) Borrar el PDF anterior de la memoria de la IA (sus conocimientos se borran en cascada)
delete from public.ai_knowledge where document_id is not null;
delete from public.ai_documents;

-- 2) Referencias (documentos, investigaciones, mediciones, correcciones de entrenadores…) ----------
create table public.vision_references (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  title text not null check (char_length(title) between 3 and 300),
  kind text not null check (kind in ('manual', 'capture_guide', 'research', 'measurement', 'coach_correction', 'pro_reference')),
  version text,
  is_primary boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'validated', 'archived')),
  body text not null default '' check (char_length(body) <= 200000),
  notes text check (char_length(notes) <= 4000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vision_references enable row level security;
create policy "vision_references: lectura" on public.vision_references for select to authenticated using (true);
create policy "vision_references: soporte crea" on public.vision_references for insert to authenticated with check ((select private.is_vision_staff()));
create policy "vision_references: soporte edita" on public.vision_references for update to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
create policy "vision_references: soporte borra" on public.vision_references for delete to authenticated using ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_references to authenticated, service_role;

-- 3) Perfil de cada ejecución (25 del manual), enlazado a nuestros golpes ---------------------------
create table public.vision_stroke_profiles (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  profile_no integer not null unique,
  slug text not null unique,
  title text not null,
  strokes text[] not null,
  objective text not null default '',
  preparation text not null default '',
  kinetic_chain text not null default '',
  impact text not null default '',
  finish text not null default '',
  physical text not null default '',
  errors text not null default '',
  indicators text not null default '',
  perspective text not null default '',
  optimal_view text not null check (optimal_view in ('side', 'front', 'back', 'oblique_front', 'oblique_back')),
  camera_distance text not null default '',
  camera_height text not null default '',
  analysis_priority text not null default '',
  technical_reference text not null default '',
  manual_id uuid references public.vision_references (id) on delete set null,
  capture_guide_id uuid references public.vision_references (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index vision_stroke_profiles_strokes_idx on public.vision_stroke_profiles using gin (strokes);
alter table public.vision_stroke_profiles enable row level security;
create policy "vision_stroke_profiles: lectura" on public.vision_stroke_profiles for select to authenticated using (true);
create policy "vision_stroke_profiles: soporte edita" on public.vision_stroke_profiles for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_stroke_profiles to authenticated, service_role;

-- 4) Rangos biomecánicos VALIDADOS con datos (vacía: solo se usan los «validated») -----------------
create table public.vision_reference_ranges (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  stroke text not null,
  variable text not null check (variable ~ '^[a-z0-9_]{2,60}$'),
  phase text check (phase in ('preparation', 'load', 'backswing', 'acceleration', 'impact', 'finish')),
  unit text not null default '' check (char_length(unit) <= 12),
  min_value numeric,
  max_value numeric,
  population text not null default 'pro' check (population in ('pro', 'competition', 'intermediate', 'beginner', 'all')),
  sample_size integer check (sample_size is null or sample_size > 0),
  method text check (char_length(method) <= 1000),
  reference_id uuid references public.vision_references (id) on delete set null,
  status text not null default 'proposed' check (status in ('proposed', 'validated', 'rejected')),
  validated_by uuid references auth.users (id) on delete set null,
  validated_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (min_value is not null or max_value is not null),
  check (status <> 'validated' or (sample_size is not null and validated_at is not null))
);
alter table public.vision_reference_ranges enable row level security;
create policy "vision_reference_ranges: lectura" on public.vision_reference_ranges for select to authenticated using (true);
create policy "vision_reference_ranges: soporte edita" on public.vision_reference_ranges for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_reference_ranges to authenticated, service_role;

-- 5) Vídeos de referencia de jugadores profesionales (vacía; se añadirán con sus anotaciones) -------
create table public.vision_reference_clips (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  stroke text not null,
  player_name text not null check (char_length(player_name) between 2 and 120),
  level text not null default 'pro' check (level in ('pro', 'competition', 'intermediate', 'beginner')),
  laterality text check (laterality in ('right', 'left')),
  view text check (view in ('side', 'front', 'back', 'oblique_front', 'oblique_back')),
  fps integer check (fps is null or fps between 15 and 1000),
  storage_path text,
  annotations jsonb not null default '{}',
  consent boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'validated', 'archived')),
  reference_id uuid references public.vision_references (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.vision_reference_clips enable row level security;
create policy "vision_reference_clips: soporte" on public.vision_reference_clips for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_reference_clips to authenticated, service_role;

-- 6) Análisis: detector usado, seguimiento de pala y captura (perspectiva y calidad) ---------------
alter table public.vision_analyses
  add column if not exists detector text not null default 'mediapipe_pose' check (detector ~ '^[a-z0-9_.-]{2,60}$'),
  add column if not exists racket_track jsonb,
  add column if not exists capture jsonb;

-- 7) Almacén PRIVADO de los documentos originales (PDF) de las referencias (solo el equipo)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vision-references', 'vision-references', false, 52428800, array['application/pdf', 'application/json', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;
create policy "vision references: el equipo sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'vision-references' and (select private.is_vision_staff()));
create policy "vision references: el equipo lee" on storage.objects for select to authenticated
  using (bucket_id = 'vision-references' and (select private.is_vision_staff()));
create policy "vision references: el equipo borra" on storage.objects for delete to authenticated
  using (bucket_id = 'vision-references' and (select private.is_vision_staff()));

-- El CONTENIDO de las referencias (texto de los PDF y los 25 perfiles) NO va en este archivo: el
-- repositorio es público. Se carga de forma privada desde Administración → Vision → Referencias
-- (archivo de importación que entrega el propietario).
