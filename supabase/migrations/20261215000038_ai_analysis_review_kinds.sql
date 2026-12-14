-- Dos textos de la IA por análisis de Vision:
--   complement → se genera solo al abrir el informe y completa el análisis
--   summary    → resumen opcional (botón «Análisis con IA»)
-- Los que ya existían eran el análisis completo: quedan como «complement».
alter table public.ai_analysis_reviews
  add column kind text not null default 'complement' check (kind in ('complement', 'summary'));
alter table public.ai_analysis_reviews drop constraint ai_analysis_reviews_pkey;
alter table public.ai_analysis_reviews add primary key (analysis_id, kind);
