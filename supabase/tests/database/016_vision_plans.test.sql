-- Planes: gratuito 3 golpes, Pro ilimitado; posición biomecánica solo con entrenador.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a3001', 'gratis@test.local'),
  ('00000000-0000-0000-0000-0000000a3002', 'pro@test.local');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a3001","role":"authenticated"}', true);
select lives_ok($$ insert into public.vision_videos (id, user_id, sport_id, kind, camera_view, take_primary)
  select gen_random_uuid(), '00000000-0000-0000-0000-0000000a3001', (select s.id from public.sports s where s.code = 'padel'), 'training', 'side', true from generate_series(1, 3) $$,
  'el plan gratuito analiza 3 golpes');
select is((select used from public.vision_my_account()), 3, 'lleva 3 de 3');
select throws_ok($$ insert into public.vision_videos (id, user_id, sport_id, kind, camera_view, take_primary)
  values (gen_random_uuid(), '00000000-0000-0000-0000-0000000a3001', (select s.id from public.sports s where s.code = 'padel'), 'training', 'side', true) $$,
  'P0001', 'vision_limit_reached', 'el cuarto golpe pide el plan Pro');
select lives_ok($$ insert into public.vision_videos (id, user_id, sport_id, kind, camera_view, take_primary)
  values (gen_random_uuid(), '00000000-0000-0000-0000-0000000a3001', (select s.id from public.sports s where s.code = 'padel'), 'training', 'back', false) $$,
  'las tomas opcionales del mismo golpe no cuentan');
delete from public.vision_videos where user_id = '00000000-0000-0000-0000-0000000a3001';
select is((select used from public.vision_my_account()), 3, 'borrar análisis no devuelve golpes');
select throws_ok($$ select public.admin_set_vision_plan('gratis@test.local', 'pro') $$, '42501', null, 'un usuario no se da el plan Pro');
select is((select enabled from public.vision_position_settings('00000000-0000-0000-0000-0000000a3001')), false, 'sin entrenador no hay posición biomecánica');

reset role;
insert into public.vision_accounts (user_id, plan) values ('00000000-0000-0000-0000-0000000a3002', 'pro');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a3002","role":"authenticated"}', true);
select lives_ok($$ insert into public.vision_videos (id, user_id, sport_id, kind, camera_view, take_primary)
  select gen_random_uuid(), '00000000-0000-0000-0000-0000000a3002', (select s.id from public.sports s where s.code = 'padel'), 'training', 'side', true from generate_series(1, 5) $$,
  'el plan Pro analiza sin límite');
select is((select unlimited from public.vision_my_account()), true, 'Pro es ilimitado');

select * from finish();
rollback;
