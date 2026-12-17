-- GNOHUB · Fase 1 (caché) y fases 2-3 del Laboratorio de calibración.
--  1. ai_calls.cache_write_tokens: tokens de entrada que se ESCRIBIERON en la caché de OpenAI
--     (se cobran a otra tarifa; forman parte de input_tokens, igual que cached_tokens).
--  2. vision_lab_framesets: los fotogramas EXACTOS de una prueba del laboratorio, para repetirla
--     con otras configuraciones (modelo, versión, razonamiento) con la misma entrada. Solo el equipo.
--  3. vision_lab_runs.review: valoración manual del equipo de cada prueba (errores inventados o
--     injustificados, calidad de correcciones y evidencias). No cambia ninguna nota.

alter table public.ai_calls add column cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0);

create table public.vision_lab_framesets (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  settings jsonb not null,
  images jsonb not null check (jsonb_typeof(images) = 'array' and octet_length(images::text) <= 8000000),
  created_by uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  unique (analysis_id, sha256)
);
create index vision_lab_framesets_analysis_idx on public.vision_lab_framesets (analysis_id, created_at desc);
alter table public.vision_lab_framesets enable row level security;
create policy "vision_lab_framesets: solo el equipo" on public.vision_lab_framesets for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()) and created_by = (select auth.uid()));
grant select, insert on public.vision_lab_framesets to authenticated;

alter table public.vision_lab_runs add column review jsonb check (review is null or (jsonb_typeof(review) = 'object' and octet_length(review::text) <= 4000));
