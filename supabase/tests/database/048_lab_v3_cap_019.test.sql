-- Laboratorio V3: máximo por ejecución 0,19 USD; las autorizaciones antiguas no se amplían.
begin;
select plan(7);

select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'vision_lab_v3_authorizations_max_usd_per_stroke_check')) like '%0.19%', 'autorizaciones: máximo 0,19 USD');
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'vision_lab_v3_runs_planned_worst_usd_check')) like '%0.19%', 'pruebas: peor caso máximo 0,19 USD');
select is((select count(*)::int from pg_constraint where conrelid = 'public.vision_lab_v3_authorizations'::regclass and pg_get_constraintdef(oid) like '%0.172%'), 0, 'no queda la restricción antigua de 0,172');

insert into auth.users (id, email) values ('f0000000-0000-0000-0000-000000000051', 'v3-cap-admin@test.playnex');
insert into public.platform_roles (user_id, role) values ('f0000000-0000-0000-0000-000000000051', 'super_admin');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000051","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'f0100000-0000-0000-0000-000000000051', id, 'back', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('f0200000-0000-0000-0000-000000000051', 'f0100000-0000-0000-0000-000000000051', 'mediapipe-pose-lite', '0.10.14', 'vision-metrics-0.1.0', 60, 60);

select throws_ok($$ insert into public.vision_lab_v3_authorizations (analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until) values ('f0200000-0000-0000-0000-000000000051', 'gpt-6.2-sol', 0.191, 2, 10, now() + interval '1 day') $$, '23514', null, 'nunca por encima de 0,19 USD');
-- Una autorización antigua de 0,172 no se amplía: no vale para un peor caso de 0,18
insert into public.vision_lab_v3_authorizations (id, analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until)
values ('f0300000-0000-0000-0000-000000000051', 'f0200000-0000-0000-0000-000000000051', 'gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day');
select is(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000051', 'f0200000-0000-0000-0000-000000000051', 0.18), null, 'la de 0,172 no cubre 0,18 (hay que renovarla)');
-- Renovada a 0,19: sí, una sola vez
insert into public.vision_lab_v3_authorizations (id, analysis_id, model, max_usd_per_stroke, price_input, price_output, valid_until)
values ('f0300000-0000-0000-0000-000000000052', 'f0200000-0000-0000-0000-000000000051', 'gpt-6.2-sol', 0.19, 2, 10, now() + interval '1 day');
select isnt(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000052', 'f0200000-0000-0000-0000-000000000051', 0.18), null, 'la renovada de 0,19 cubre 0,18');
select is(public.lab_v3_consume_authorization('f0300000-0000-0000-0000-000000000052', 'f0200000-0000-0000-0000-000000000051', 0.18), null, 'y solo una vez');

select * from finish();
rollback;
