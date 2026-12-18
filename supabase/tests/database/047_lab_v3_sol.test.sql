-- Laboratorio V3 (evaluador real): autorización de un solo uso por análisis, solo super_admin.
begin;
select plan(14);

select ok((select relrowsecurity from pg_class where oid = 'public.vision_lab_v3_authorizations'::regclass), 'las autorizaciones V3 tienen RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.vision_lab_v3_runs'::regclass), 'las pruebas V3 tienen RLS');

insert into auth.users (id, email) values
  ('f0000000-0000-0000-0000-000000000041', 'v3-admin@test.playnex'),
  ('f0000000-0000-0000-0000-000000000042', 'v3-support@test.playnex'),
  ('f0000000-0000-0000-0000-000000000043', 'v3-player@test.playnex');
insert into public.platform_roles (user_id, role) values
  ('f0000000-0000-0000-0000-000000000041', 'super_admin'),
  ('f0000000-0000-0000-0000-000000000042', 'support');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000043","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'f0100000-0000-0000-0000-000000000001', id, 'back', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('f0200000-0000-0000-0000-000000000001', 'f0100000-0000-0000-0000-000000000001', 'mediapipe-pose-lite', '0.10.14', 'vision-metrics-0.1.0', 60, 60);

-- Un jugador y el equipo de soporte no pueden autorizar gasto
select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until) values ('f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day') $$, '42501', null, 'un jugador no puede autorizar gasto');
select throws_ok($$ select public.lab_v3_consume_authorization(gen_random_uuid(), 'f0200000-0000-0000-0000-000000000001', 0.1) $$, '42501', null, 'un jugador no puede consumir autorizaciones');
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000042","role":"authenticated"}', true);
select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until) values ('f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day') $$, '42501', null, 'soporte tampoco puede autorizar gasto');

-- super_admin: autoriza con su usuario, nunca por encima de 0,172 USD ni más de 2 días, ni ya usada
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000041","role":"authenticated"}', true);
select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until) values ('f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.2, 2, 10, now() + interval '1 day') $$, '23514', null, 'el tope por ejecución nunca supera 0,19 USD (desde la 063)');
select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until) values ('f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '3 days') $$, '23514', null, 'la autorización caduca en 2 días como máximo');
select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until, used_at) values ('f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day', now()) $$, '42501', null, 'no se puede crear ya usada');
insert into public.vision_lab_v3_authorizations (id, analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until)
values ('f0300000-0000-0000-0000-000000000001', 'f0200000-0000-0000-0000-000000000001', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day');

select is(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000001', 'f0200000-0000-0000-0000-000000000099', 0.1), null, 'no vale para otro análisis');
select is(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000001', 'f0200000-0000-0000-0000-000000000001', 0.18), null, 'no vale si el peor caso supera su tope');
select isnt(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000001', 'f0200000-0000-0000-0000-000000000001', 0.15), null, 'se consume una vez y abre su prueba');
select is(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000001', 'f0200000-0000-0000-0000-000000000001', 0.15), null, 'una segunda vez ya no vale (un solo uso)');
select ok(public.lab_v3_finish_run((select id from public.vision_lab_v3_runs where authorization_id = 'f0300000-0000-0000-0000-000000000001'), 'completed', 0.08, '{}'::jsonb, null), 'cierra su prueba');
select ok(not public.lab_v3_finish_run((select id from public.vision_lab_v3_runs where authorization_id = 'f0300000-0000-0000-0000-000000000001'), 'failed', 0, '{}'::jsonb, null), 'una prueba cerrada no se puede reescribir');

select * from finish();
rollback;
