-- GNOHUB · motor biomecánico: configuración versionada, resultados y revisiones de entrenadores.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('ae000000-0000-0000-0000-000000000001', 'bio1@test.playnex'),
  ('ae000000-0000-0000-0000-000000000002', 'bio2@test.playnex');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ae000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'ae100000-0000-0000-0000-000000000001', id, 'side', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('ae200000-0000-0000-0000-000000000001', 'ae100000-0000-0000-0000-000000000001', 'mediapipe-pose-heavy', '0.10.14', 'gnohub-biomech-0.1.0', 100, 95);

select lives_ok(
  $$ insert into public.vision_biomech_results (analysis_id, engine, measurement, result, score, confidence, classification)
     values ('ae200000-0000-0000-0000-000000000001', 'gnohub-biomech-0.1.0', '{}', '{}', 72.5, 0.64, 'functional_variant') $$,
  'el jugador guarda el resultado del motor de su análisis'
);
select is((select classification from public.vision_biomech_results), 'functional_variant', 'y lo ve');
select throws_ok(
  $$ insert into public.vision_biomech_configs (version, config) values ('9.9', '{}') $$,
  '42501', null, 'un jugador no puede cambiar la configuración del motor'
);
select throws_ok(
  $$ insert into public.vision_diagnosis_reviews (analysis_id, player_id, item_key, item_label, verdict)
     values ('ae200000-0000-0000-0000-000000000001', 'ae000000-0000-0000-0000-000000000001', 'rule:arm', 'Dependencia del brazo', 'confirm') $$,
  '42501', null, 'el propio jugador no valida sus diagnósticos (solo un entrenador o el equipo)'
);

select set_config('request.jwt.claims', '{"sub":"ae000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_biomech_results), 0, 'otro jugador no ve el resultado');
select throws_ok(
  $$ insert into public.vision_biomech_results (analysis_id, engine, measurement, result, confidence, classification)
     values ('ae200000-0000-0000-0000-000000000001', 'x', '{}', '{}', 0.5, 'compatible') $$,
  '42501', null, 'ni puede guardar resultados en un análisis ajeno'
);

reset role;
-- Solo una configuración activa a la vez; la puntuación va de 0 a 100 y la confianza de 0 a 1
insert into public.vision_biomech_configs (version, status, config) values ('0.1', 'active', '{"version":"0.1"}');
select throws_ok(
  $$ insert into public.vision_biomech_configs (version, status, config) values ('0.2', 'active', '{}') $$,
  '23505', null, 'solo una versión activa del motor'
);
select throws_ok(
  $$ update public.vision_biomech_results set confidence = 1.5 $$,
  '23514', null, 'la confianza va de 0 a 1'
);
select has_column('public', 'vision_stroke_profiles', 'observability', 'perfiles con criterios de observabilidad');

select * from finish();
rollback;
