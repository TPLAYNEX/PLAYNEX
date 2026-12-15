-- Memoria, golpes por familias, global/borrador y entrenadores.
begin;
select plan(16);

select is((select count(*)::int from public.vision_stroke_guides where active), 36, '36 golpes activos (guía de objetivos tácticos)');
select is((select count(*)::int from public.vision_stroke_guides where active and category = 'attack'), 14, '14 golpes de ataque');
select ok(not (select active from public.vision_stroke_guides where stroke = 'resto'), 'el resto antiguo queda inactivo');
select ok((select count(*) from public.vision_knowledge where category = 'general') >= 5, 'la memoria tiene metodología general');
select ok(exists (select 1 from public.vision_knowledge where metric = 'contact_knee_flexion' and stroke_category = 'defense'), 'hay explicación de cómo mejorar por medida y familia');
select is((select column_default from information_schema.columns where table_name = 'vision_videos' and column_name = 'in_global'), 'false', 'un vídeo nuevo empieza en borrador');

-- Jugador, entrenador de un club y otro usuario
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e1001', 'jugador-m@test.local'),
  ('00000000-0000-0000-0000-0000000e1002', 'coach-m@test.local'),
  ('00000000-0000-0000-0000-0000000e1003', 'otro-m@test.local');
insert into public.organizations (id, name, slug, country_code, time_zone, currency, status)
  values ('00000000-0000-0000-0000-0000000e1010', 'Club M', 'club-m-test', 'ES', 'Europe/Madrid', 'EUR', 'active');
-- Al crearse queda pendiente; se aprueba como lo haría el equipo PuntoLab
update public.organizations set status = 'active' where id = '00000000-0000-0000-0000-0000000e1010';
insert into public.organization_members (organization_id, user_id, role)
  values ('00000000-0000-0000-0000-0000000e1010', '00000000-0000-0000-0000-0000000e1002', 'coach');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e1001","role":"authenticated"}', true);
select throws_ok($$ select public.vision_add_coach('otro-m@test.local') $$, 'P0001', 'not_a_coach', 'solo se vincula a entrenadores o clubes');
select lives_ok($$ select public.vision_add_coach('COACH-M@test.local') $$, 'el jugador vincula a su entrenador');
select is((select count(*)::int from public.vision_my_coaching()), 1, 'el jugador ve a su entrenador');
insert into public.vision_questions (question) values ('¿Cómo mejoro la bandeja?');
select is((select count(*)::int from public.vision_questions), 1, 'el jugador guarda su pregunta');
select throws_ok(
  $$ insert into public.vision_player_methodology (player_id, title) values ('00000000-0000-0000-0000-0000000e1001', 'Me lo invento') $$,
  '42501', null, 'el jugador no se escribe su metodología personalizada');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e1002","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.vision_player_methodology (player_id, title, body) values ('00000000-0000-0000-0000-0000000e1001', 'Plan de revés', 'Trabajar el giro de hombros') $$,
  'el entrenador vinculado sube metodología');
select is((select count(*)::int from public.vision_questions), 0, 'el entrenador no ve las preguntas del jugador');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e1003","role":"authenticated"}', true);
select throws_ok(
  $$ insert into public.vision_player_methodology (player_id, title) values ('00000000-0000-0000-0000-0000000e1001', 'Intruso') $$,
  '42501', null, 'un usuario no vinculado no puede subir metodología');
select is((select count(*)::int from public.vision_player_methodology), 0, 'ni puede verla');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e1001","role":"authenticated"}', true);
select is((select title from public.vision_player_methodology), 'Plan de revés', 'el jugador ve su metodología personalizada');

select * from finish();
rollback;
