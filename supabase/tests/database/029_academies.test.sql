-- Mi academia: invitación por email, aceptación, entrenamientos y privacidad.
begin;
select plan(16);

insert into auth.users (id, email) values
  ('ad000000-0000-0000-0000-000000000001', 'dueno@academia.test'),
  ('ad000000-0000-0000-0000-000000000002', 'entrenador@academia.test'),
  ('ad000000-0000-0000-0000-000000000003', 'jugador@academia.test'),
  ('ad000000-0000-0000-0000-000000000004', 'otro@academia.test');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 1-2 Crear la academia: el propietario queda como miembro activo
insert into public.academies (id, name) values ('ad100000-0000-0000-0000-000000000001', 'Academia Prueba');
select is((select role || '/' || status from public.academy_members where user_id = 'ad000000-0000-0000-0000-000000000001'), 'owner/active', 'el propietario es miembro activo');
select ok(exists (select 1 from public.academies where id = 'ad100000-0000-0000-0000-000000000001'), 'el propietario ve su academia');

-- 3-5 Invitar por email (solo cuentas registradas)
select lives_ok($$ select public.academy_invite('ad100000-0000-0000-0000-000000000001', 'Entrenador@Academia.test', 'coach') $$, 'invita a un entrenador por email');
select lives_ok($$ select public.academy_invite('ad100000-0000-0000-0000-000000000001', 'jugador@academia.test', 'player') $$, 'invita a un jugador por email');
select throws_ok($$ select public.academy_invite('ad100000-0000-0000-0000-000000000001', 'nadie@academia.test', 'player') $$, 'P0001', 'user_not_found', 'solo usuarios registrados');

-- 6 El equipo no ve evaluaciones de un jugador que aún no ha aceptado
select is((select count(*)::int from public.academy_player_evaluations('ad100000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000003')), 0, 'sin aceptar, nada');

-- 7-8 El jugador recibe aviso y acepta
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select ok(exists (select 1 from public.notifications where kind = 'academy'), 'el jugador recibe el aviso');
select public.academy_respond('ad100000-0000-0000-0000-000000000001', true);
select is((select status from public.academy_members where user_id = 'ad000000-0000-0000-0000-000000000003'), 'active', 'el jugador acepta');

-- 9 Un jugador no puede invitar
select throws_ok($$ select public.academy_invite('ad100000-0000-0000-0000-000000000001', 'otro@academia.test', 'player') $$, '42501', null, 'un jugador no invita');

-- 10-11 El entrenador acepta; no puede invitar a otros entrenadores
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select public.academy_respond('ad100000-0000-0000-0000-000000000001', true);
select is((select count(*)::int from public.academy_roster('ad100000-0000-0000-0000-000000000001')), 3, 'el entrenador ve a todos los miembros');
select throws_ok($$ select public.academy_invite('ad100000-0000-0000-0000-000000000001', 'otro@academia.test', 'coach') $$, '42501', null, 'solo el propietario invita entrenadores');

-- 12-13 El entrenador crea un entrenamiento y se lo envía al jugador
insert into public.academy_trainings (id, academy_id, title, exercises) values
  ('ad200000-0000-0000-0000-000000000001', 'ad100000-0000-0000-0000-000000000001', 'Lunes', '[{"phase":"warmup","kind":"live_ball","minutes":10,"text":"Peloteo"}]');
select lives_ok($$ insert into public.academy_training_assignments (training_id, user_id) values ('ad200000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000003') $$, 'envía el entrenamiento a un miembro');
select throws_ok($$ insert into public.academy_training_assignments (training_id, user_id) values ('ad200000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000004') $$, '42501', null, 'no se envía a quien no es de la academia');

-- 14 Observaciones del jugador
select lives_ok($$ insert into public.academy_player_notes (academy_id, player_id, notes) values ('ad100000-0000-0000-0000-000000000001', 'ad000000-0000-0000-0000-000000000003', 'Le cuesta la bandeja') $$, 'el entrenador escribe observaciones');

-- 15-16 El jugador ve su entrenamiento, pero no las observaciones; otro usuario no ve nada
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select is((select count(*)::int from public.academy_trainings) + (select count(*)::int from public.academy_player_notes), 1, 'el jugador ve su entrenamiento y no las observaciones');
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is((select count(*)::int from public.academies) + (select count(*)::int from public.academy_trainings), 0, 'otro usuario no ve la academia');
reset role;

select * from finish();
rollback;
