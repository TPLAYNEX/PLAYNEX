-- Imagen del club al registrarlo.
begin;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d6001', 'duena-img@test.local'),
  ('00000000-0000-0000-0000-0000000d6002', 'ajeno-img@test.local');
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
  values ('00000000-0000-0000-0000-0000000d6010', 'Club Imagen', 'club-imagen', 'ES', 'Europe/Madrid', 'EUR');
insert into public.organization_members (organization_id, user_id, role)
  values ('00000000-0000-0000-0000-0000000d6010', '00000000-0000-0000-0000-0000000d6001', 'owner')
  on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d6001","role":"authenticated"}', true);
select lives_ok($$ select public.set_club_image('00000000-0000-0000-0000-0000000d6010', '00000000-0000-0000-0000-0000000d6010/portada.jpg') $$,
  'la dueña pone la imagen del club');
select throws_ok($$ select public.set_club_image('00000000-0000-0000-0000-0000000d6010', 'otro-club/portada.jpg') $$,
  'P0001', 'invalid_path', 'la imagen tiene que estar en la carpeta del club');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d6002","role":"authenticated"}', true);
select throws_ok($$ select public.set_club_image('00000000-0000-0000-0000-0000000d6010', null) $$,
  '42501', 'not_allowed', 'alguien de fuera no puede cambiarla');
reset role;

select is((select image_path from public.organizations where slug = 'club-imagen'),
  '00000000-0000-0000-0000-0000000d6010/portada.jpg', 'la imagen queda guardada');

select * from finish();
rollback;
