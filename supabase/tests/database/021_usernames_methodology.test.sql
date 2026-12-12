-- Nombres de usuario, solicitud de metodología al entrenador y nombre de la metodología.
begin;
select plan(10);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000d6001', 'coach-us@test.local', '{"display_name":"Coach Uno","username":"coach_uno"}'),
  ('00000000-0000-0000-0000-0000000d6002', 'jugador-us@test.local', '{"display_name":"José Ñoño"}'),
  ('00000000-0000-0000-0000-0000000d6003', 'otro-us@test.local', '{"display_name":"José Ñoño"}');
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
  values ('00000000-0000-0000-0000-0000000d6010', 'Club Usuarios', 'club-usuarios', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = '00000000-0000-0000-0000-0000000d6010';
insert into public.organization_members (organization_id, user_id, role)
  values ('00000000-0000-0000-0000-0000000d6010', '00000000-0000-0000-0000-0000000d6001', 'coach');

select is((select username from public.profiles where id = '00000000-0000-0000-0000-0000000d6001'), 'coach_uno', 'se respeta el nombre elegido al registrarse');
select is((select username from public.profiles where id = '00000000-0000-0000-0000-0000000d6002'), 'josenono', 'si no lo elige, se genera sin tildes');
select is((select username from public.profiles where id = '00000000-0000-0000-0000-0000000d6003'), 'josenono1', 'y no se repite');
select ok(not exists (select 1 from public.profiles where username is null), 'todas las cuentas tienen nombre de usuario');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d6002","role":"authenticated"}', true);
select ok(public.vision_request_coach('@coach_uno') is not null, 'el jugador solicita la metodología por nombre de usuario');
select throws_ok($$ select public.vision_request_coach('josenono1') $$, 'P0001', 'not_a_coach', 'solo a cuentas de entrenador');
select is((select status from public.vision_my_coaching() where coach_username = 'coach_uno'), 'requested', 'queda pendiente del entrenador');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d6001","role":"authenticated"}', true);
select lives_ok($$ insert into public.vision_coach_methodologies (name) values ('Método Uno') $$, 'el entrenador pone nombre a su metodología');
select lives_ok($$ select public.vision_respond_player('00000000-0000-0000-0000-0000000d6002', true) $$, 'y acepta la solicitud');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d6002","role":"authenticated"}', true);
select is((select methodology_name || ':' || status from public.vision_my_coaching() where coach_username = 'coach_uno'), 'Método Uno:active', 'el jugador ve el nombre de la metodología aplicada');

select * from finish();
rollback;
