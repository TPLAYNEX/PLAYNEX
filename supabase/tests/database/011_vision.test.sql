-- Pruebas de PuntoLab Vision: privacidad de los datos del jugador, metodología y etiquetado.
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('ab000000-0000-0000-0000-000000000001', 'vision1@test.playnex'),
  ('ab000000-0000-0000-0000-000000000002', 'vision2@test.playnex'),
  ('ab000000-0000-0000-0000-000000000003', 'vision-staff@test.playnex');
insert into public.platform_roles (user_id, role) values ('ab000000-0000-0000-0000-000000000003', 'support');

-- 1
select is(
  (select count(*)::int from public.vision_methodologies where status = 'active'),
  1,
  'Hay una metodología activa de partida'
);
-- 2
select ok(exists (select 1 from storage.buckets where id = 'vision-videos' and not public), 'Los vídeos van a un almacén privado');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into public.vision_videos (id, sport_id, camera_view, consent_others)
select 'ab100000-0000-0000-0000-000000000001', id, 'back', true from public.sports where code = 'padel';
insert into public.vision_analyses (id, video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
values ('ab200000-0000-0000-0000-000000000001', 'ab100000-0000-0000-0000-000000000001', 'mediapipe-pose-lite', '0.10.14', 'vision-metrics-0.1.0', 100, 90);
insert into public.vision_metrics (analysis_id, code, value, unit, kind, confidence, frames)
values ('ab200000-0000-0000-0000-000000000001', 'stance_width_ratio', 1.6, '×', 'measured', 0.6, 90);

-- 3
select is((select count(*)::int from public.vision_metrics), 1, 'El jugador ve sus métricas');
-- 4
select throws_ok(
  $$ insert into public.vision_metrics (analysis_id, code, value, unit, kind) values ('ab200000-0000-0000-0000-000000000001', 'x_metric', null, '', 'measured') $$,
  '23514', null, 'Una métrica medida necesita valor'
);
-- 5: los jugadores no editan la metodología
select throws_ok(
  $$ insert into public.vision_methodologies (sport_id, version, name, config) select id, 99, 'Pirata', '{}' from public.sports where code = 'padel' $$,
  '42501', null, 'Solo el equipo de PuntoLab cambia la metodología'
);

-- Otro jugador no ve nada ni puede colgar análisis en vídeos ajenos
select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 6
select is((select count(*)::int from public.vision_videos), 0, 'Nadie ve los vídeos de otro jugador');
-- 7
select is((select count(*)::int from public.vision_metrics), 0, 'Nadie ve las métricas de otro jugador');
-- 8
select throws_ok(
  $$ insert into public.vision_analyses (video_id, model, model_version, algorithm_version, frames_analyzed, frames_with_player)
     values ('ab100000-0000-0000-0000-000000000001', 'm', '1', '1', 1, 1) $$,
  '42501', 'owner_mismatch', 'No se puede añadir un análisis al vídeo de otro'
);
-- 9: solo un plan activo por jugador
insert into public.vision_plans (reevaluate_on) values (current_date + 14);
select throws_ok($$ insert into public.vision_plans (reevaluate_on) values (current_date + 14) $$, '23505', null, 'Un único plan activo por jugador');

-- Equipo: etiqueta solo vídeos guardados con consentimiento para entrenar modelos
select set_config('request.jwt.claims', '{"sub":"ab000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
-- 10
select is((select count(*)::int from public.vision_videos), 1, 'El soporte puede ver los vídeos (para ayudar al jugador)');
-- 11
select throws_ok(
  $$ insert into public.vision_labels (video_id, start_ms, end_ms, stroke, quality) values ('ab100000-0000-0000-0000-000000000001', 0, 900, 'derecha', 'correct') $$,
  '42501', null, 'Sin consentimiento para entrenar modelos no se etiqueta'
);
-- 12: activar una versión archiva la anterior
insert into public.vision_methodologies (id, sport_id, version, name, config)
select 'ab300000-0000-0000-0000-000000000001', id, 6, 'Versión 6', '{"areas":[],"indicators":[],"rules":{}}' from public.sports where code = 'padel';
select public.vision_activate_methodology('ab300000-0000-0000-0000-000000000001');
select is(
  (select array_agg(version::text || status::text order by version) from public.vision_methodologies),
  array['1archived', '2archived', '3archived', '4archived', '5archived', '6active'],
  'Activar una versión archiva la anterior'
);

select * from finish();
rollback;
