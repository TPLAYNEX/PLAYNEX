-- Área entrenador: invitación aceptada y metodología personalizada del entrenador aplicada a sus alumnos.
begin;
select plan(11);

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
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', true);
select throws_ok($$ select public.vision_invite_player('coach-a@test.local') $$, 'P0001', 'not_a_coach', 'un jugador no puede invitar');
select throws_ok(
  $$ insert into public.vision_coach_stroke_guides (stroke, steps, positions) values ('bandeja', '[]', '[]') $$,
  '42501', null, 'un jugador no tiene metodología de entrenador');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2002","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.vision_coach_stroke_guides (stroke, steps, positions) values ('bandeja', '[{"title":"Clave","detail":"Codo alto"}]', '[]') $$,
  'el entrenador personaliza la bandeja en su metodología');
select lives_ok($$ select public.vision_invite_player('JUGADOR-A@test.local') $$, 'el entrenador invita al jugador');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f2001","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_custom_guide('00000000-0000-0000-0000-0000000f2001', 'bandeja')), 0, 'sin aceptar, sus golpes siguen la base');
select is((select count(*)::int from public.vision_coach_stroke_guides), 0, 'sin aceptar, no ve la metodología del entrenador');
select lives_ok($$ select public.vision_respond_coach('00000000-0000-0000-0000-0000000f2002', true) $$, 'el jugador acepta');
select is((select steps->0->>'detail' from public.vision_custom_guide('00000000-0000-0000-0000-0000000f2001', 'bandeja')), 'Codo alto', 'al aceptar, su bandeja se analiza con la metodología del entrenador');
select is((select count(*)::int from public.vision_custom_guide('00000000-0000-0000-0000-0000000f2001', 'remate')), 0, 'los golpes no personalizados siguen la base');
select lives_ok($$ select public.vision_respond_coach('00000000-0000-0000-0000-0000000f2002', false) $$, 'el jugador puede desvincular a su entrenador');

select * from finish();
rollback;
