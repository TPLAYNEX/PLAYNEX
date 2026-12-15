-- El golpe completo: ANTES (desplazamiento y preparación), DURANTE (apoyos y peso en el impacto) y
-- DESPUÉS (terminación y recuperación), en todos los golpes. Hasta ahora las guías comprobaban casi
-- solo el instante del impacto (por ejemplo, no se medía si el jugador daba el paso adelante en la volea).
--
-- 1) Se añaden a la guía de cada golpe las comprobaciones nuevas, según su familia. Solo se añaden
--    las que el golpe aún no tiene; lo que el equipo técnico haya puesto se respeta.
-- 2) Metodología v4: la nota incluye «Antes del golpe» y «Después del golpe» (se crea a partir de la
--    activa y se activa solo si la activa es la v3 de partida). Valores provisionales, a ajustar con vídeos reales.
--
-- Medidas (en «largos de tronco» = hombros → cadera):
--   pre_step  paso hacia la bola · pre_split_step split-step · pre_feet_set_s pies colocados a tiempo
--   pre_knee_load carga de piernas · contact_stance apoyos en el impacto · contact_balance peso hacia el golpe
--   post_balance equilibrio al terminar · post_recovery recuperación · post_ready_s pala lista

-- 1) Guías ----------------------------------------------------------------------------------------------
with fam(stroke, family) as (
  select unnest(array['saque']), 'serve'
  union all select unnest(array['derecha_plana','reves_plano','derecha_liftada','reves_liftado','salida_pared_derecha','salida_pared_reves',
    'doble_pared_abierta_derecha','doble_pared_abierta_reves','doble_pared_cerrada_derecha','doble_pared_cerrada_reves']), 'baseline'
  union all select unnest(array['globo_alto_derecha','globo_alto_reves','globo_rapido_derecha','globo_rapido_reves','chiquita_derecha','chiquita_reves']), 'lobs'
  union all select unnest(array['volea_cortada_derecha','volea_cortada_reves','volea_plana_derecha','volea_plana_reves','volea_bloqueo_derecha',
    'volea_bloqueo_reves','volea_reja_derecha','volea_reja_reves','volea_transicion_derecha','volea_transicion_reves']), 'volleys'
  union all select unnest(array['dejada']), 'dropShot'
  union all select unnest(array['bandeja','vibora','gancho','rulo']), 'overheads'
  union all select unnest(array['remate_liftado','remate_plano','remate_por_tres','remate_por_cuatro']), 'smashes'
),
add(family, positions) as (
  values
  ('volleys', $j$[
    {"phase": "Desplazamiento", "cue": "Split-step cuando golpea el rival, para salir rápido a la bola", "metric": "pre_split_step", "min": 0.04},
    {"phase": "Desplazamiento", "cue": "Paso hacia delante, hacia la bola, antes de golpear", "metric": "pre_step", "min": 0.3},
    {"phase": "Impacto", "cue": "Golpea con los pies abiertos tras el paso (pie contrario delante)", "metric": "contact_stance", "min": 0.6},
    {"phase": "Impacto", "cue": "Peso hacia delante al golpear, no hacia atrás", "metric": "contact_balance", "min": 0},
    {"phase": "Terminación", "cue": "Termina equilibrado, con la cadera sobre los apoyos", "metric": "post_balance", "max": 0.35},
    {"phase": "Recuperación", "cue": "Pala otra vez delante del cuerpo, lista para la siguiente volea", "metric": "post_ready_s", "max": 0.8}
  ]$j$::jsonb),
  ('baseline', $j$[
    {"phase": "Desplazamiento", "cue": "Split-step antes de salir a la bola", "metric": "pre_split_step", "min": 0.04},
    {"phase": "Desplazamiento", "cue": "Paso de apoyo hacia la bola para golpear", "metric": "pre_step", "min": 0.25},
    {"phase": "Desplazamiento", "cue": "Llega con tiempo y los pies colocados antes de golpear", "metric": "pre_feet_set_s", "min": 0.15},
    {"phase": "Preparación", "cue": "Carga las piernas al preparar el golpe", "metric": "pre_knee_load", "min": 20},
    {"phase": "Impacto", "cue": "Golpea con los apoyos abiertos y asentados", "metric": "contact_stance", "min": 0.6},
    {"phase": "Impacto", "cue": "El peso va hacia el golpe, no hacia atrás", "metric": "contact_balance", "min": -0.1},
    {"phase": "Terminación", "cue": "Termina equilibrado, sin perder la posición", "metric": "post_balance", "max": 0.4},
    {"phase": "Recuperación", "cue": "Recolócate después de golpear", "metric": "post_recovery", "min": 0.25}
  ]$j$::jsonb),
  ('lobs', $j$[
    {"phase": "Desplazamiento", "cue": "Paso de apoyo hacia la bola para golpear", "metric": "pre_step", "min": 0.2},
    {"phase": "Preparación", "cue": "Piernas flexionadas para levantar la bola desde abajo", "metric": "pre_knee_load", "min": 20},
    {"phase": "Impacto", "cue": "Apoyos abiertos y estables en el impacto", "metric": "contact_stance", "min": 0.5},
    {"phase": "Terminación", "cue": "Termina equilibrado", "metric": "post_balance", "max": 0.4},
    {"phase": "Recuperación", "cue": "Tras el globo, recolócate (sube o cubre tu zona)", "metric": "post_recovery", "min": 0.3}
  ]$j$::jsonb),
  ('dropShot', $j$[
    {"phase": "Desplazamiento", "cue": "Paso hacia la bola, cerca de la red", "metric": "pre_step", "min": 0.2},
    {"phase": "Impacto", "cue": "Peso hacia delante, acompañando la bola", "metric": "contact_balance", "min": 0},
    {"phase": "Terminación", "cue": "Termina equilibrado", "metric": "post_balance", "max": 0.35},
    {"phase": "Recuperación", "cue": "Pala lista enseguida: el rival puede llegar", "metric": "post_ready_s", "max": 1.0}
  ]$j$::jsonb),
  ('overheads', $j$[
    {"phase": "Desplazamiento", "cue": "Split-step y salida rápida a colocarte bajo la bola", "metric": "pre_split_step", "min": 0.04},
    {"phase": "Impacto", "cue": "El peso va hacia delante en el impacto", "metric": "contact_balance", "min": 0},
    {"phase": "Terminación", "cue": "Termina equilibrado, sin caer hacia atrás", "metric": "post_balance", "max": 0.4},
    {"phase": "Recuperación", "cue": "Recupera la red después del golpe", "metric": "post_recovery", "min": 0.3},
    {"phase": "Recuperación", "cue": "Pala delante, lista para la siguiente", "metric": "post_ready_s", "max": 1.0}
  ]$j$::jsonb),
  ('smashes', $j$[
    {"phase": "Desplazamiento", "cue": "Split-step y colocación bajo la bola", "metric": "pre_split_step", "min": 0.04},
    {"phase": "Preparación", "cue": "Carga las piernas para impulsarte", "metric": "pre_knee_load", "min": 20},
    {"phase": "Impacto", "cue": "El peso va hacia el golpe", "metric": "contact_balance", "min": 0},
    {"phase": "Terminación", "cue": "Termina equilibrado tras el remate", "metric": "post_balance", "max": 0.45},
    {"phase": "Recuperación", "cue": "Recolócate en la red después del remate", "metric": "post_recovery", "min": 0.3}
  ]$j$::jsonb),
  ('serve', $j$[
    {"phase": "Preparación", "cue": "Flexiona las piernas antes de sacar", "metric": "pre_knee_load", "min": 15},
    {"phase": "Impacto", "cue": "Paso adelante pasando el peso a la pierna delantera", "metric": "contact_balance", "min": 0},
    {"phase": "Recuperación", "cue": "Sube a la red después del saque", "metric": "post_recovery", "min": 0.4},
    {"phase": "Recuperación", "cue": "Pala lista delante del cuerpo al llegar a la red", "metric": "post_ready_s", "max": 1.2}
  ]$j$::jsonb)
)
update public.vision_stroke_guides g
set positions = g.positions || coalesce((
  select jsonb_agg(p)
  from jsonb_array_elements(a.positions) p
  where not exists (select 1 from jsonb_array_elements(g.positions) q where q ->> 'metric' = p ->> 'metric')
), '[]'::jsonb)
from fam f
join add a on a.family = f.family
where g.stroke = f.stroke;

-- 2) Metodología v4 ----------------------------------------------------------------------------------------
do $$
declare
  v_sport uuid := (select id from public.sports where code = 'padel');
  v_active record;
  v_areas jsonb;
  v_inds jsonb;
begin
  select * into v_active from public.vision_methodologies where sport_id = v_sport and status = 'active';
  if v_active.version is distinct from 3 then return; end if;

  v_areas := (v_active.config -> 'areas') || $j$[
    {"code": "antes", "name": "Antes del golpe (desplazamiento y preparación)", "weight": 1},
    {"code": "despues", "name": "Después del golpe (terminación y recuperación)", "weight": 0.75}
  ]$j$::jsonb;

  -- La preparación pasa a «Antes» y la terminación a «Después»
  v_inds := (
    select jsonb_agg(case
      when i ->> 'code' = 'preparation' then jsonb_set(i, '{area}', '"antes"')
      when i ->> 'code' = 'follow' then jsonb_set(i, '{area}', '"despues"')
      else i end)
    from jsonb_array_elements(v_active.config -> 'indicators') i
  ) || $j$[
    {"code": "step", "name": "Paso hacia la bola", "area": "antes", "metric": "pre_step",
     "scale": {"type": "higher", "poor": 0, "good": 0.3, "excellent": 0.6}, "weight": 1.5, "impact": 5,
     "issue": "No das el paso hacia la bola antes de golpear", "strength": "Das el paso hacia la bola"},
    {"code": "split_step", "name": "Split-step", "area": "antes", "metric": "pre_split_step",
     "scale": {"type": "higher", "poor": 0, "good": 0.04, "excellent": 0.1}, "weight": 0.5, "impact": 3,
     "issue": "No haces el split-step antes de salir a la bola", "strength": "Buen split-step"},
    {"code": "feet_set", "name": "Pies colocados a tiempo", "area": "antes", "metric": "pre_feet_set_s",
     "scale": {"type": "range", "min": 0.15, "max": 0.8, "tolerance": 0.2}, "weight": 0.75, "impact": 3,
     "issue": "Llegas justo y golpeas en movimiento", "strength": "Llegas a tiempo y colocado"},
    {"code": "knee_load", "name": "Carga de piernas", "area": "antes", "metric": "pre_knee_load",
     "scale": {"type": "higher", "poor": 10, "good": 25, "excellent": 40}, "weight": 1, "impact": 4,
     "issue": "No cargas las piernas al preparar el golpe", "strength": "Buena carga de piernas"},
    {"code": "stance", "name": "Apoyos en el impacto", "area": "mecanica", "metric": "contact_stance",
     "scale": {"type": "higher", "poor": 0.3, "good": 0.6, "excellent": 0.9}, "weight": 0.75, "impact": 3,
     "issue": "Golpeas con los pies juntos, sin apoyos", "strength": "Buenos apoyos en el impacto"},
    {"code": "weight_forward", "name": "Peso hacia el golpe", "area": "mecanica", "metric": "contact_balance",
     "scale": {"type": "higher", "poor": -0.2, "good": 0, "excellent": 0.15}, "weight": 1, "impact": 4,
     "issue": "Golpeas con el peso hacia atrás", "strength": "Golpeas con el peso hacia delante"},
    {"code": "finish_balance", "name": "Equilibrio al terminar", "area": "despues", "metric": "post_balance",
     "scale": {"type": "lower", "excellent": 0.15, "good": 0.3, "poor": 0.6}, "weight": 1, "impact": 3,
     "issue": "Pierdes el equilibrio al terminar el golpe", "strength": "Terminas equilibrado"},
    {"code": "recovery", "name": "Recuperación", "area": "despues", "metric": "post_recovery",
     "scale": {"type": "higher", "poor": 0.05, "good": 0.25, "excellent": 0.5}, "weight": 1, "impact": 4,
     "issue": "Te quedas parado después de golpear", "strength": "Te recolocas rápido tras golpear"},
    {"code": "ready", "name": "Pala lista para la siguiente", "area": "despues", "metric": "post_ready_s",
     "scale": {"type": "lower", "excellent": 0.4, "good": 0.8, "poor": 1.4}, "weight": 0.75, "impact": 3,
     "issue": "Tardas en volver a tener la pala preparada", "strength": "Pala lista enseguida"}
  ]$j$::jsonb;

  insert into public.vision_methodologies (sport_id, version, name, status, notes, config)
  values (
    v_sport, 4, 'El golpe completo v4 (sin validar)', 'draft',
    'Como la v3, más «Antes del golpe» (paso hacia la bola, split-step, pies colocados, carga de piernas), apoyos y peso en el impacto, y «Después del golpe» (equilibrio, recuperación y pala lista). Valores provisionales.',
    jsonb_set(jsonb_set(v_active.config, '{areas}', v_areas), '{indicators}', v_inds)
  )
  on conflict (sport_id, version) do nothing;
  update public.vision_methodologies set status = 'archived' where sport_id = v_sport and status = 'active';
  update public.vision_methodologies set status = 'active', activated_at = now() where sport_id = v_sport and version = 4;
end;
$$;

-- 3) Ejercicios para trabajar antes y después del golpe (el plan de mejora los propone) -----------------
insert into public.vision_exercises (sport_id, code, name, description, targets, level_min, level_max, min_age, equipment, minutes, difficulty, status)
select s.id, e.code, e.name, e.description, e.targets, e.level_min, e.level_max, e.min_age, e.equipment, e.minutes, e.difficulty, 'active'
from public.sports s,
(values
  ('volea_paso_adelante', 'Volea con paso adelante', 'En la red, el compañero lanza a media altura. Antes de cada volea da un paso hacia delante con el pie contrario a la mano que golpea y golpea con el peso en ese pie. 4 series de 10 por lado.', array['step','stance','weight_forward'], 0, 7, 8, 'Compañero o cesta de bolas', 12, 2),
  ('split_step_reaccion', 'Split-step y salida', 'Saltito con los dos pies justo cuando el compañero golpea (o da una palmada) y salida rápida al lado que indica. 4 series de 8.', array['split_step','feet_set'], 0, 7, 8, 'Compañero', 8, 1),
  ('llegar_colocado', 'Llegar antes que la bola', 'Desde el centro, desplazarse a la bola lanzada y quedarse quieto y colocado antes de que bote; golpear solo cuando ya estás parado. 4 series de 8.', array['feet_set','step'], 0, 7, 8, 'Compañero o cesta de bolas', 10, 2),
  ('carga_piernas_sombra', 'Sombra con carga de piernas', 'Golpes sin bola bajando la cadera al preparar (como sentarse un poco) y subiendo al golpear. 3 series de 10 por lado.', array['knee_load'], 0, 7, 8, null, 8, 1),
  ('terminar_y_aguantar', 'Terminar y aguantar 2 segundos', 'Después de cada golpe, quedarse 2 s quieto en la posición final sin perder el equilibrio. 3 series de 10.', array['finish_balance'], 0, 7, 6, 'Compañero o cesta de bolas', 8, 1),
  ('golpe_y_recolocacion', 'Golpe y vuelta al sitio', 'Tras cada golpe, volver con pasos cortos a la posición base y dejar la pala preparada delante antes del siguiente lanzamiento. 4 series de 8.', array['recovery','ready'], 0, 7, 8, 'Compañero o cesta de bolas', 10, 2)
) as e(code, name, description, targets, level_min, level_max, min_age, equipment, minutes, difficulty)
where s.code = 'padel'
on conflict (code) do nothing;
