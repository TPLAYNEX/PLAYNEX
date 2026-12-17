-- La evaluación V2 completa cabe en ai_analysis_reviews (límite ampliado a 200.000 caracteres).
begin;
select plan(2);
select is(
  (select count(*)::int from pg_constraint where conrelid = 'public.ai_analysis_reviews'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%char_length(content)%'),
  1, 'un solo límite de tamaño para el contenido');
select ok(
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'ai_analysis_reviews_content_size') like '%200000%',
  'el límite admite 200.000 caracteres');
select * from finish();
rollback;
