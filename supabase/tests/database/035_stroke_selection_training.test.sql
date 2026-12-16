-- Selección previa del golpe y muestras de entrenamiento (etiqueta del usuario y verificada aparte).
begin;
select plan(7);

insert into auth.users (id, email) values
  ('af000000-0000-0000-0000-000000000001', 'tr1@test.playnex'),
  ('af000000-0000-0000-0000-000000000002', 'tr2@test.playnex');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others, consent_training, laterality, perspective_deg, camera_side)
select 'af100000-0000-0000-0000-000000000001', id, 'side', true, true, 'left', 90, 'left' from public.sports where code = 'padel';
insert into public.vision_videos (id, sport_id, camera_view, consent_others, consent_training)
select 'af100000-0000-0000-0000-000000000002', id, 'side', true, false from public.sports where code = 'padel';

select lives_ok(
  $$ insert into public.vision_training_samples (video_id, user_stroke, laterality, perspective_deg, camera_side)
     values ('af100000-0000-0000-0000-000000000001', 'volea_cortada_derecha', 'left', 90, 'left') $$,
  'con permiso de entrenamiento, el jugador aporta la muestra con su etiqueta'
);
select throws_ok(
  $$ insert into public.vision_training_samples (video_id, user_stroke, laterality) values ('af100000-0000-0000-0000-000000000002', 'bandeja', 'left') $$,
  '42501', null, 'sin permiso de entrenamiento no se guarda la muestra'
);
select throws_ok(
  $$ insert into public.vision_videos (id, sport_id, camera_view, consent_others, perspective_deg) select 'af100000-0000-0000-0000-000000000003', id, 'side', true, 60 from public.sports where code = 'padel' $$,
  '23514', null, 'la perspectiva solo puede ser 0, 45, 90, 135 o 180 grados'
);
-- El propio jugador no puede verificar su etiqueta
update public.vision_training_samples set verified_stroke = 'bandeja', verified_at = now();
select is((select count(*)::int from public.vision_training_samples where verified_stroke is not null), 0, 'el jugador no verifica su propia etiqueta');

select set_config('request.jwt.claims', '{"sub":"af000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_training_samples), 0, 'otro jugador no ve las muestras');

reset role;
update public.vision_training_samples set verified_stroke = 'volea_cortada_derecha', verified_at = now();
select is((select verified_stroke from public.vision_training_samples), 'volea_cortada_derecha', 'la verificada queda aparte de la del usuario');
select throws_ok(
  $$ update public.vision_training_samples set verified_at = null $$,
  '23514', null, 'una etiqueta verificada lleva su fecha'
);

select * from finish();
rollback;
