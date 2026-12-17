-- Corrección de mano dominante y perspectiva (además del golpe) reutilizando el vídeo.
-- Cada análisis guarda con qué mano y perspectiva se evaluó (null = las del vídeo), para que el
-- análisis ORIGINAL se conserve tal como estaba aunque el vídeo pase a tener los datos corregidos.
alter table public.vision_analyses
  add column laterality text check (laterality is null or laterality in ('right', 'left')),
  add column perspective_deg smallint check (perspective_deg is null or perspective_deg in (0, 45, 90, 135, 180));
comment on column public.vision_analyses.laterality is 'Mano dominante con la que se evaluó este análisis (null = la del vídeo).';
comment on column public.vision_analyses.perspective_deg is 'Perspectiva con la que se evaluó este análisis (null = la del vídeo).';
