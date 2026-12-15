-- El golpe completo: las guías comprueban antes, durante y después, y la nota lo incluye.
begin;
select plan(6);

select ok(
  (select positions @> '[{"metric": "pre_step"}]' from public.vision_stroke_guides where stroke = 'volea_plana_derecha'),
  'la volea de derecha comprueba el paso hacia delante'
);
select ok(
  (select bool_and(exists (select 1 from jsonb_array_elements(positions) p where p ->> 'phase' in ('Desplazamiento', 'Preparación'))
               and exists (select 1 from jsonb_array_elements(positions) p where p ->> 'phase' in ('Terminación', 'Recuperación')))
   from public.vision_stroke_guides
   where active and stroke = any (array['saque','derecha_plana','reves_plano','derecha_liftada','reves_liftado','salida_pared_derecha','salida_pared_reves',
     'doble_pared_abierta_derecha','doble_pared_abierta_reves','doble_pared_cerrada_derecha','doble_pared_cerrada_reves','globo_alto_derecha','globo_alto_reves',
     'globo_rapido_derecha','globo_rapido_reves','chiquita_derecha','chiquita_reves','volea_cortada_derecha','volea_cortada_reves','volea_plana_derecha',
     'volea_plana_reves','volea_bloqueo_derecha','volea_bloqueo_reves','volea_reja_derecha','volea_reja_reves','volea_transicion_derecha',
     'volea_transicion_reves','dejada','bandeja','vibora','gancho','rulo','remate_liftado','remate_plano','remate_por_tres','remate_por_cuatro'])),
  'los 36 golpes comprueban algo antes y algo después del impacto'
);
select ok(
  (select bool_and((select count(*) from jsonb_array_elements(positions) p where p ->> 'metric' = 'post_balance') <= 1)
   from public.vision_stroke_guides),
  'no se duplican comprobaciones'
);
select ok(
  (select config -> 'areas' @> '[{"code": "antes"}, {"code": "despues"}]' from public.vision_methodologies where status = 'active'),
  'la evaluación activa incluye antes y después del golpe'
);
select ok(
  (select config -> 'indicators' @> '[{"code": "step", "metric": "pre_step"}]' from public.vision_methodologies where status = 'active'),
  'el paso hacia la bola cuenta en la nota'
);

select ok(
  (select config -> 'indicators' @> '[{"code": "grip", "metric": "ai_grip"}, {"code": "kinetic_chain", "metric": "ai_kinetic_chain"}]' from public.vision_methodologies where status = 'active'),
  'la nota incluye la técnica vista por la IA (empuñadura, cadena cinética…)'
);

select * from finish();
rollback;
