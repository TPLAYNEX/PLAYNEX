-- GNOHUB · selección previa del golpe y base para entrenar un clasificador automático.
--  1) El vídeo guarda la LATERALIDAD declarada (diestro/zurdo), la PERSPECTIVA de grabación
--     (0° frontal, 45° frontal oblicua, 90° lateral, 135° posterior oblicua, 180° posterior, respecto a
--     la orientación del jugador hacia la red), el LADO de la cámara y la comprobación del golpe.
--  2) Muestras de entrenamiento supervisado (solo con permiso del jugador para entrenar): golpe
--     elegido por el usuario, datos biomecánicos extraídos y, aparte, la etiqueta VERIFICADA por un
--     entrenador o el equipo. Nunca se mezclan las dos etiquetas.

alter table public.vision_videos
  add column if not exists laterality text check (laterality in ('right', 'left')),
  add column if not exists perspective_deg smallint check (perspective_deg in (0, 45, 90, 135, 180)),
  add column if not exists camera_side text check (camera_side in ('left', 'right')),
  add column if not exists stroke_check jsonb;

create table public.vision_training_samples (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  video_id uuid not null unique references public.vision_videos (id) on delete cascade,
  analysis_id uuid references public.vision_analyses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  -- Etiqueta del USUARIO (lo que eligió antes de grabar)
  user_stroke text not null check (user_stroke ~ '^[a-z0-9_]{2,40}$'),
  laterality text not null check (laterality in ('right', 'left')),
  perspective_deg smallint check (perspective_deg in (0, 45, 90, 135, 180)),
  camera_side text check (camera_side in ('left', 'right')),
  stroke_check jsonb,
  -- Datos biomecánicos extraídos (medición del motor) y versión
  features jsonb,
  engine text,
  -- Etiqueta VERIFICADA por un entrenador o el equipo (aparte)
  verified_stroke text check (verified_stroke ~ '^[a-z0-9_]{2,40}$'),
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  verification_note text check (char_length(verification_note) <= 1000),
  created_at timestamptz not null default now(),
  check ((verified_stroke is null) = (verified_at is null))
);
create index vision_training_samples_stroke_idx on public.vision_training_samples (user_stroke, verified_stroke);
alter table public.vision_training_samples enable row level security;
create policy "vision_training_samples: ver" on public.vision_training_samples for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_vision_staff()) or (select private.is_linked_coach(user_id)));
-- Solo con el permiso de entrenamiento del vídeo
create policy "vision_training_samples: el jugador aporta los suyos" on public.vision_training_samples for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and verified_stroke is null
    and exists (select 1 from public.vision_videos v where v.id = video_id and v.user_id = (select auth.uid()) and v.consent_training)
  );
-- La verificación la hace un entrenador vinculado o el equipo (no el propio jugador)
create policy "vision_training_samples: entrenador verifica" on public.vision_training_samples for update to authenticated
  using ((select private.is_vision_staff()) or (select private.is_linked_coach(user_id)))
  with check ((select private.is_vision_staff()) or (select private.is_linked_coach(user_id)));
create policy "vision_training_samples: el jugador retira los suyos" on public.vision_training_samples for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.vision_training_samples to authenticated, service_role;
