-- Pruebas de la fase 2: registro con consentimientos y nivel de jugador.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email, raw_user_meta_data) values
  ('44444444-4444-4444-4444-444444444444', 'carla@test.playnex',
   '{"first_name":"Carla","display_name":"Carla R.","birth_date":"1995-04-12",
     "consents":["terms","privacy","marketing","inventado"],"consents_version":"v1"}'),
  ('55555555-5555-5555-5555-555555555555', 'dani@test.playnex', '{"display_name":"Dani"}');

-- 1–3. El registro guarda fecha de nacimiento y consentimientos válidos
select is(
  (select birth_date from public.profiles where id = '44444444-4444-4444-4444-444444444444'),
  date '1995-04-12',
  'La fecha de nacimiento del registro se guarda en el perfil'
);

select is(
  (select count(*)::int from public.consents where user_id = '44444444-4444-4444-4444-444444444444'),
  3,
  'Se registran los consentimientos válidos y se ignoran los desconocidos'
);

select is(
  (select count(*)::int from public.consents where user_id = '55555555-5555-5555-5555-555555555555'),
  0,
  'Un registro sin consentimientos no rompe nada'
);

-- Carla se autoevalúa -------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

insert into public.player_sport_profiles (user_id, sport_id, level, level_source, matches_played, reliability)
select '44444444-4444-4444-4444-444444444444', id, 3.25, 'club', 50, 90
from public.sports where code = 'padel';

-- 4. No puede hacerse pasar por nivel validado ni inventarse partidos
select results_eq(
  $$ select level_source::text, matches_played, reliability::int
     from public.player_sport_profiles
     where user_id = '44444444-4444-4444-4444-444444444444' $$,
  $$ values ('self_assessment', 0, 0) $$,
  'Un jugador solo puede crear un nivel autoevaluado, sin partidos'
);

-- 5. Puede repetir el cuestionario mientras no tenga partidos
update public.player_sport_profiles set level = 3.75
where user_id = '44444444-4444-4444-4444-444444444444';
select is(
  (select level from public.player_sport_profiles where user_id = '44444444-4444-4444-4444-444444444444'),
  3.75::numeric(3, 2),
  'Puede rehacer su autoevaluación antes de jugar partidos'
);

-- 6. Nivel fuera de la escala
select throws_ok(
  $$ update public.player_sport_profiles set level = 8
     where user_id = '44444444-4444-4444-4444-444444444444' $$,
  '23514',
  null,
  'El nivel debe estar entre 0 y 7'
);

-- 7. Consentimientos: los ve ella
select is(
  (select count(*)::int from public.consents),
  3,
  'Cada usuario ve sus propios consentimientos'
);

-- Dani ----------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);

-- 8. Dani no ve el nivel de Carla
select is(
  (select count(*)::int from public.player_sport_profiles),
  0,
  'Un jugador no ve el nivel de otro (hasta la fase de comunidad)'
);

-- 9. Dani no ve los consentimientos de Carla
select is(
  (select count(*)::int from public.consents),
  0,
  'Un usuario no ve los consentimientos de otro'
);

-- Simulamos que Carla ya ha jugado (lo haría el sistema de partidos)
reset role;
select set_config('request.jwt.claims', '', true);
update public.player_sport_profiles set matches_played = 5
where user_id = '44444444-4444-4444-4444-444444444444';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

-- 10. Con partidos jugados ya no puede autoevaluarse
select throws_ok(
  $$ update public.player_sport_profiles set level = 6
     where user_id = '44444444-4444-4444-4444-444444444444' $$,
  '42501',
  null,
  'Con partidos jugados, el nivel ya no es autoevaluable'
);

select * from finish();
rollback;
