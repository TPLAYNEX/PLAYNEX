-- La evaluación V2 guardada (trazable: errores, apartados, control de calidad) supera los 20.000
-- caracteres del límite original de ai_analysis_reviews y no se podía guardar (análisis b2c33034,
-- 17-12-2026). Se amplía a 200.000 caracteres. El límite original se creó sin nombre propio.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.ai_analysis_reviews'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%char_length(content)%'
  loop
    execute format('alter table public.ai_analysis_reviews drop constraint %I', c);
  end loop;
end $$;
alter table public.ai_analysis_reviews add constraint ai_analysis_reviews_content_size check (char_length(content) between 1 and 200000);
