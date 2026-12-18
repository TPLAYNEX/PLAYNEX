-- Laboratorio V3: pruebas guardadas aparte y permisos de gasto solo de super_admin.
begin;
select plan(8);

select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'vision_lab_runs_kind_check')) like '%v3_eval%', 'las pruebas V3 se guardan en el laboratorio, no en las evaluaciones de jugadores');
select ok((select relrowsecurity from pg_class where oid = 'public.vision_lab_v3_authorizations'::regclass), 'las autorizaciones V3 tienen RLS');

insert into auth.users (id, email) values
  ('f0000000-0000-0000-0000-000000000031', 'v3-admin@test.playnex'),
  ('f0000000-0000-0000-0000-000000000032', 'v3-support@test.playnex'),
  ('f0000000-0000-0000-0000-000000000033', 'v3-player@test.playnex');
insert into public.platform_roles (user_id, role) values
  ('f0000000-0000-0000-0000-000000000031', 'super_admin'),
  ('f0000000-0000-0000-0000-000000000032', 'support');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000033","role":"authenticated"}', true);
select throws_ok($$ insert into public.vision_lab_v3_authorizations (model, max_usd_per_stroke, price_input, price_output, valid_until) values ('gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day') $$, '42501', null, 'un jugador no puede autorizar gasto');
select is((select count(*)::int from public.vision_lab_v3_authorizations), 0, 'ni ve las autorizaciones');

select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000032","role":"authenticated"}', true);
select throws_ok($$ insert into public.vision_lab_v3_authorizations (model, max_usd_per_stroke, price_input, price_output, valid_until) values ('gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day') $$, '42501', null, 'soporte tampoco puede autorizar gasto');

select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000031","role":"authenticated"}', true);
select lives_ok($$ insert into public.vision_lab_v3_authorizations (model, max_usd_per_stroke, price_input, price_output, valid_until) values ('gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day') $$, 'super_admin autoriza con su propio usuario');
select throws_ok($$ insert into public.vision_lab_v3_authorizations (model, max_usd_per_stroke, price_input, price_output, valid_until, approved_by) values ('gpt-6.2-sol', 0.172, 2, 10, now() + interval '1 day', 'f0000000-0000-0000-0000-000000000032') $$, '42501', null, 'no puede firmar en nombre de otro');
select throws_ok($$ insert into public.vision_lab_v3_authorizations (model, max_usd_per_stroke, price_input, price_output, valid_until) values ('gpt-6.2-sol', 0.2, 2, 10, now() + interval '1 day') $$, '23514', null, 'el tope por golpe nunca supera 0,172 USD');

select * from finish();
rollback;
