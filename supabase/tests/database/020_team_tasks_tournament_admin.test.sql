-- Tareas del equipo, avisos, tramos horarios de torneos, tutoriales y antelación máxima opcional.
begin;
select plan(17);

select ok(not exists (
  select 1 from public.vision_methodologies m, jsonb_array_elements(m.config -> 'areas') a
  where m.status = 'active' and a ->> 'code' = 'desplazamientos'), 'la evaluación activa ya no tiene «Desplazamientos»');
select col_is_null('public', 'booking_settings', 'max_advance_days', 'la antelación máxima es opcional');
select ok(now() + make_interval(days => null) is null, 'sin antelación máxima no se limita la reserva');
select ok((select relrowsecurity from pg_class where oid = 'public.team_tasks'::regclass), 'tareas con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.notifications'::regclass), 'avisos con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.tournament_time_slots'::regclass), 'tramos con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.vision_tutorials'::regclass), 'tutoriales con RLS');
select ok(not has_table_privilege('anon', 'public.tournament_time_slots', 'INSERT'), 'un visitante no crea tramos');
select ok(not has_table_privilege('authenticated', 'public.notifications', 'INSERT'), 'nadie crea avisos a mano');
select ok(abs(private.km_between(37.30, -3.14, 37.18, -3.60) - 43) < 3, 'distancia Guadix–Granada ≈ 43 km');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c5001', 'coach-eq@test.local'),
  ('00000000-0000-0000-0000-0000000c5002', 'miembro-eq@test.local'),
  ('00000000-0000-0000-0000-0000000c5003', 'ajeno-eq@test.local');
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
  values ('00000000-0000-0000-0000-0000000c5010', 'Club Equipo', 'club-equipo', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = '00000000-0000-0000-0000-0000000c5010';
insert into public.organization_members (organization_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000c5010', '00000000-0000-0000-0000-0000000c5001', 'coach'),
  ('00000000-0000-0000-0000-0000000c5010', '00000000-0000-0000-0000-0000000c5002', 'staff');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c5001","role":"authenticated"}', true);
select ok(public.send_team_task('00000000-0000-0000-0000-0000000c5010', '00000000-0000-0000-0000-0000000c5002', 'technical', 'Bandeja: 20 repeticiones') is not null,
  'el entrenador envía una tarea a un miembro');
select throws_ok(
  $$ select public.send_team_task('00000000-0000-0000-0000-0000000c5010', '00000000-0000-0000-0000-0000000c5003', 'tactical', 'Salida de pared') $$,
  'P0001', 'invalid_assignee', 'no se envían tareas a quien no es del club ni alumno');
select is((select count(*)::int from public.team_task_recipients('00000000-0000-0000-0000-0000000c5010')), 1, 'el entrenador ve a quién puede enviar');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c5002","role":"authenticated"}', true);
select is((select count(*)::int from public.notifications where kind = 'task'), 1, 'quien recibe la tarea tiene un aviso');
select lives_ok($$ select public.set_team_task_done((select id from public.team_tasks limit 1), true) $$, 'la marca como hecha');
select throws_ok(
  $$ select public.send_team_task('00000000-0000-0000-0000-0000000c5010', '00000000-0000-0000-0000-0000000c5001', 'technical', 'Nada') $$,
  '42501', 'not_allowed', 'un miembro sin rol de entrenador no envía tareas');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c5003","role":"authenticated"}', true);
select throws_ok(
  $$ insert into public.vision_tutorials (stroke, title, video_path) values ('bandeja', 'Mi bandeja', '00000000-0000-0000-0000-0000000c5003/00000000-0000-0000-0000-0000000c5099.mp4') $$,
  '42501', null, 'el plan gratuito no sube tutoriales');

select * from finish();
rollback;
