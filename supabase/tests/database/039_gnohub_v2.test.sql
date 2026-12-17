-- V2: chat ligado solo a análisis propios, correcciones desactivables y ajustes públicos.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('d0000000-0000-0000-0000-000000000001', 'v2a@test.playnex'),
  ('d0000000-0000-0000-0000-000000000002', 'v2b@test.playnex');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'd1000000-0000-0000-0000-000000000001', id, 'side', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'mediapipe-pose-heavy', '0.10.14', 'x', 36, 36);

select lives_ok($$ insert into public.ai_conversations (title, analysis_id) values ('Mi golpe', 'd2000000-0000-0000-0000-000000000001') $$, 'chat ligado a mi análisis');
select ok((select (public.ai_public_settings()) ? 'vision_eval'), 'los ajustes públicos de la IA se pueden leer');

select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ insert into public.ai_conversations (title, analysis_id) values ('Ajeno', 'd2000000-0000-0000-0000-000000000001') $$, '42501', null, 'no se puede ligar un chat a un análisis ajeno');
select is((select count(*)::int from public.ai_conversations), 0, 'ni ver conversaciones de otro');

reset role;
select is((select value->>'staff' from public.ai_settings where key = 'vision_eval'), 'v2', 'la evaluación v2 empieza solo para administración');

select * from finish();
rollback;
