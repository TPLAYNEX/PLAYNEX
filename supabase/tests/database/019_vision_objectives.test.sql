-- Objetivos de los golpes, mecánica por paso y metodología v2.
begin;
select plan(5);
select ok((select bool_and(objective is not null) from public.vision_stroke_guides where active), 'todos los golpes activos tienen objetivo');
select ok((select bool_and(steps -> 0 ? 'joints') from public.vision_stroke_guides where active and updated_by is null), 'cada paso explica qué articulaciones se activan');
select ok(exists (select 1 from public.vision_stroke_guides where stroke = 'volea_bloqueo_reves' and active), 'variantes por objetivo (volea de bloqueo)');
select ok(not (select active from public.vision_stroke_guides where stroke = 'remate'), 'el remate genérico queda inactivo');
select ok(not exists (
  select 1 from public.vision_methodologies m, jsonb_array_elements(m.config -> 'areas') a
  where m.version = 2 and a ->> 'code' = 'biomecanica'), 'la metodología v2 ya no evalúa «biomecánica y equilibrio»');
select * from finish();
rollback;
