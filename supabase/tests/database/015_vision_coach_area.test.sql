-- Área entrenador: invitación aceptada por el jugador y metodología personalizada por golpe.
begin;
select plan(10);

select ok((select bool_and(required_view = 'side') from public.vision_stroke_guides), 'la toma de lado es obligatoria en todos los golpes');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f2001', 'jugador-a@test.local'),
  ('00000000-0000-0000-0000-0000000f2002', 'coach-a@test.local');
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
  values ('00000000-0000-0000-0000-0000000f2010', 'Club A', 'club-a-area', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = '00000000-0000-0000-0000-0000000f2010';
insert into public.organization_members (organization_id, user_id, role)
  values ('00000000-0000-0000-0000-0000000f2010', '00000000-0000-0000-0000-0000000f2002', 'coach');

set local role authenticated;
-- El jugador no puede invitar a nadie (no es entrenador)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', true);
select throws_ok($$ select public.vision_invite_player('coach-a@test.local') $$, 'P0001', 'not_a_coach', 'un jugador no puede invitar');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2002","role":"authenticated"}', true);
select lives_ok($$ select public.vision_invite_player('JUGADOR-A@test.local') $$, 'el entrenador invita al jugador');
select throws_ok(
  $$ insert into public.vision_player_stroke_guides (player_id, stroke, steps, positions) values ('00000000-0000-0000-0000-0000000f2001', 'bandeja', '[]', '[]') $$,
  '42501', null, 'sin aceptar la invitación no puede personalizar');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', true);
select is((select status from public.vision_my_coaching()), 'pending', 'el jugador ve la invitación pendiente');
select lives_ok($$ select public.vision_respond_coach('00000000-0000-0000-0000-0000000f2002', true) $$, 'el jugador acepta');
select throws_ok(
  $$ insert into public.vision_player_stroke_guides (player_id, coach_id, stroke, steps, positions) values ('00000000-0000-0000-0000-0000000f2001', '00000000-0000-0000-0000-0000000f2001', 'bandeja', '[]', '[]') $$,
  '42501', null, 'el jugador no se personaliza su propia metodología');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2002","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.vision_player_stroke_guides (player_id, stroke, steps, positions) values ('00000000-0000-0000-0000-0000000f2001', 'bandeja', '[{"title":"Clave","detail":"Codo alto"}]', '[]') $$,
  'con la invitación aceptada, el entrenador personaliza un golpe');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', true);
select is((select steps->0->>'detail' from public.vision_player_stroke_guides where stroke = 'bandeja'), 'Codo alto', 'el jugador ve su bandeja personalizada');
select lives_ok($$ select public.vision_respond_coach('00000000-0000-0000-0000-0000000f2002', false) $$, 'el jugador puede desvincular a su entrenador');

select * from finish();
rollback;
