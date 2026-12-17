-- Trabajos de IA: uno por análisis, solo del propio jugador, y nadie más los ve.
begin;
select plan(8);

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'job1@test.playnex'),
  ('c0000000-0000-0000-0000-000000000002', 'job2@test.playnex');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'c1000000-0000-0000-0000-000000000001', id, 'side', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'mediapipe-pose-heavy', '0.10.14', 'gnohub-biomech-0.1.0', 36, 36);
select lives_ok($$ insert into public.vision_ai_jobs (analysis_id) values ('c2000000-0000-0000-0000-000000000001') $$, 'el jugador crea el trabajo de su análisis');
select throws_ok($$ insert into public.vision_ai_jobs (analysis_id) values ('c2000000-0000-0000-0000-000000000001') $$, '23505', null, 'no se puede duplicar: un trabajo por análisis');
select lives_ok($$ update public.vision_ai_jobs set status = 'running', openai_response_id = 'resp_x' where analysis_id = 'c2000000-0000-0000-0000-000000000001' $$, 'y lo actualiza');
select is((select count(*)::int from public.vision_ai_jobs where status = 'running' and analysis_id = 'c2000000-0000-0000-0000-000000000001'), 1, 'el estado queda guardado');

insert into public.ai_analysis_reviews (analysis_id, kind, content, model) values
  ('c2000000-0000-0000-0000-000000000001', 'complement', 'informe', 'x'),
  ('c2000000-0000-0000-0000-000000000001', 'visual', '{}', 'x');
delete from public.ai_analysis_reviews where analysis_id = 'c2000000-0000-0000-0000-000000000001';
select is((select string_agg(kind, ',') from public.ai_analysis_reviews where analysis_id = 'c2000000-0000-0000-0000-000000000001'), 'visual', 'el dueño puede rehacer el informe, pero la evaluación no se borra');

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_ai_jobs), 0, 'otro jugador no lo ve');
delete from public.ai_analysis_reviews where analysis_id = 'c2000000-0000-0000-0000-000000000001';
reset role;
select is((select count(*)::int from public.ai_analysis_reviews where analysis_id = 'c2000000-0000-0000-0000-000000000001'), 1, 'otro jugador no puede borrar nada');
set local role authenticated;
select throws_ok($$ insert into public.vision_ai_jobs (analysis_id, user_id) values ('c2000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002') $$, '42501', null, 'ni puede crear trabajos sobre análisis ajenos');

select * from finish();
rollback;
