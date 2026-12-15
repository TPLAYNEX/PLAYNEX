-- Comentario de la IA sobre un análisis: solo lo ve y lo crea quien puede ver el análisis.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('ac000000-0000-0000-0000-000000000001', 'rev1@test.playnex'),
  ('ac000000-0000-0000-0000-000000000002', 'rev2@test.playnex');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ac000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'ac100000-0000-0000-0000-000000000001', id, 'back', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('ac200000-0000-0000-0000-000000000001', 'ac100000-0000-0000-0000-000000000001', 'mediapipe-pose-lite', '0.10.14', 'vision-metrics-0.1.0', 100, 90);

select lives_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, content, model) values ('ac200000-0000-0000-0000-000000000001', 'Buen golpe', 'claude-sonnet-5-5') $$,
  'el dueño guarda el comentario de la IA'
);
select is((select count(*)::int from public.ai_analysis_reviews), 1, 'el dueño lo ve');
select lives_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, kind, content, model) values ('ac200000-0000-0000-0000-000000000001', 'summary', 'Resumen', 'claude-sonnet-5-5') $$,
  'también guarda el resumen del mismo análisis'
);
select throws_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, kind, content, model) values ('ac200000-0000-0000-0000-000000000001', 'summary', 'Otro', 'm') $$,
  '23505', null, 'solo un resumen por análisis'
);
select lives_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, kind, content, model) values ('ac200000-0000-0000-0000-000000000001', 'intro', 'Resumen para el chat', 'claude-sonnet-5-5') $$,
  'guarda el resumen con el que empieza el chat'
);
select lives_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, kind, content, model) values ('ac200000-0000-0000-0000-000000000001', 'summary_position', 'Resumen con biomecánica', 'claude-sonnet-5-5') $$,
  'guarda aparte el resumen con la biomecánica en la nota'
);

select set_config('request.jwt.claims', '{"sub":"ac000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.ai_analysis_reviews), 0, 'otro jugador no lo ve');
select throws_ok(
  $$ insert into public.ai_analysis_reviews (analysis_id, content, model) values ('ac200000-0000-0000-0000-000000000001', 'x', 'm') $$,
  '42501', null, 'otro jugador no puede escribirlo'
);
reset role;

select * from finish();
rollback;
