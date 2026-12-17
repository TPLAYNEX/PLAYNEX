-- Corrección del golpe SIN volver a subir el vídeo (17-12-2026).
-- Cuando el golpe elegido no es el del vídeo, el jugador lo corrige y se hace un análisis NUEVO que
-- reutiliza el vídeo, el esqueleto, los fotogramas y las mediciones (no dependen del golpe).
-- El análisis anterior NO se modifica en su evaluación: solo se anota con qué golpe se evaluó y
-- cuál lo sustituye.
alter table public.vision_analyses
  add column stroke text check (stroke is null or stroke ~ '^[a-z_]{2,40}$'),
  add column reused_from uuid references public.vision_analyses (id) on delete set null,
  add column superseded_by uuid references public.vision_analyses (id) on delete set null;
comment on column public.vision_analyses.stroke is 'Golpe con el que se evaluó este análisis (null = el del vídeo).';
comment on column public.vision_analyses.reused_from is 'Análisis cuyos datos (vídeo, esqueleto, fotogramas, mediciones) se reutilizaron.';
comment on column public.vision_analyses.superseded_by is 'Análisis que lo sustituye tras corregir el golpe.';
create unique index vision_analyses_reused_from_once on public.vision_analyses (reused_from) where reused_from is not null;
