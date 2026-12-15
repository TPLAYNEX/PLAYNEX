-- Tercer texto de la IA por análisis: «intro», el resumen del golpe (unas 10 líneas) con el que
-- arranca el chat «¿Qué quieres aprender hoy?» cuando se abre desde ese análisis.
alter table public.ai_analysis_reviews drop constraint if exists ai_analysis_reviews_kind_check;
alter table public.ai_analysis_reviews add constraint ai_analysis_reviews_kind_check check (kind in ('complement', 'summary', 'intro'));
