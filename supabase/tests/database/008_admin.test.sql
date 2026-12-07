-- Pruebas de la fase 9: administración (incidencias, suspensión, roles y métricas).
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a9000000-0000-0000-0000-000000000001', 'super@test.playnex', '{"display_name":"Super"}'),
  ('a9000000-0000-0000-0000-000000000002', 'soporte@test.playnex', '{"display_name":"Soporte"}'),
  ('a9000000-0000-0000-0000-000000000003', 'usuario@test.playnex', '{"display_name":"Usuario"}'),
  ('a9000000-0000-0000-0000-000000000004', 'otro@test.playnex', '{"display_name":"Otro"}');
insert into public.platform_roles (user_id, role) values
  ('a9000000-0000-0000-0000-000000000001', 'super_admin'),
  ('a9000000-0000-0000-0000-000000000002', 'support');

set local role authenticated;

-- Un usuario normal no entra en las herramientas de administración
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
-- 1
select throws_ok($$ select public.admin_metrics() $$, '42501', 'forbidden', 'Las métricas son solo para la administración');
-- 2
select throws_ok($$ select public.admin_list_users('') $$, '42501', 'forbidden', 'La lista de usuarios es solo para la administración');

-- Incidencias: el usuario reporta a otro y solo ve las suyas
-- 3
select lives_ok(
  $$ insert into public.reports (kind, target_id, message) values ('player', 'a9000000-0000-0000-0000-000000000004', 'No se presentó al partido y no avisó.') $$,
  'Un usuario puede reportar'
);
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
-- 4
select is((select count(*)::int from public.reports), 0, 'Nadie ve las incidencias de otros');

-- Soporte: ve métricas e incidencias, suspende, pero no da roles
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 5
select ok((public.admin_metrics() ->> 'reports_open')::int >= 1, 'La administración ve las incidencias abiertas en las métricas');
-- 6
select ok(
  exists (select 1 from jsonb_array_elements(public.admin_list_users('usuario@')) x where x ->> 'email' = 'usuario@test.playnex'),
  'Busca usuarios por email'
);
-- 7
select throws_ok(
  $$ select public.admin_set_platform_role('a9000000-0000-0000-0000-000000000003', 'support') $$,
  '42501', 'forbidden', 'Solo un super_admin da roles de plataforma'
);
-- 8
select throws_ok(
  $$ select public.admin_set_suspension('a9000000-0000-0000-0000-000000000001', true, 'x') $$,
  '42501', 'forbidden', 'Soporte no puede suspender a un super_admin'
);
select public.admin_set_suspension('a9000000-0000-0000-0000-000000000003', true, 'Comportamiento inadecuado');
select public.admin_resolve_report((select id from public.reports limit 1), 'resolved', 'Avisado');
-- 9
select is((select status::text from public.reports limit 1), 'resolved', 'La administración resuelve incidencias');

-- El usuario suspendido no puede crear cosas ni levantarse la suspensión
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
-- 10
select throws_ok(
  $$ insert into public.americanos (sport_id, name, starts_at, location_name)
     select id, 'Americano', now() + interval '1 day', 'Pista' from public.sports where code = 'padel' $$,
  '42501', 'account_suspended', 'Una cuenta suspendida no puede organizar'
);
update public.profiles set suspended_at = null where id = 'a9000000-0000-0000-0000-000000000003';
-- 11
select ok((select suspended_at is not null from public.profiles where id = 'a9000000-0000-0000-0000-000000000003'), 'Nadie se quita su propia suspensión');

-- Super admin: nivel manual, roles y protección del último super_admin
select set_config('request.jwt.claims', '{"sub":"a9000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select public.admin_set_level('a9000000-0000-0000-0000-000000000004', 6.5);
-- 12
select is(
  (select level::text || '/' || level_source::text from public.player_sport_profiles where user_id = 'a9000000-0000-0000-0000-000000000004'),
  '6.50/club',
  'La administración fija un nivel verificado'
);
-- 13
select lives_ok($$ select public.admin_set_platform_role('a9000000-0000-0000-0000-000000000003', 'support') $$, 'Un super_admin da roles');
-- 14
select throws_ok(
  $$ select public.admin_set_platform_role('a9000000-0000-0000-0000-000000000001', null) $$,
  'P0001', 'last_super_admin', 'La plataforma nunca se queda sin super_admin'
);
-- 15
select ok(jsonb_array_length(public.admin_activity(50)) >= 3, 'Las acciones quedan en el registro de actividad');

select * from finish();
rollback;
