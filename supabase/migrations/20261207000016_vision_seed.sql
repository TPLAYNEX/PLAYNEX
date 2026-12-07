-- PLAYNEX · 0016 · PLAYNEX Vision: metodología y ejercicios de partida
--
-- BORRADOR INICIAL SIN VALIDAR. Valores de referencia provisionales para
-- poner el sistema en marcha; los revisa y sustituye José Antonio Jiménez
-- (autor de la metodología) desde Administración → Vision, creando una
-- versión nueva. Las evaluaciones guardan siempre la versión usada.

insert into public.vision_methodologies (sport_id, version, name, status, activated_at, notes, config)
select s.id, 1, 'Borrador inicial v1 (sin validar)', 'active', now(),
  'Versión de partida para poner en marcha el motor. Los valores de referencia son provisionales y deben calibrarse con vídeos reales y criterio experto antes de presentarse como validados.',
  $json${
    "areas": [
      {"code": "tecnica", "name": "Técnica (preparación)", "weight": 1},
      {"code": "biomecanica", "name": "Biomecánica y equilibrio", "weight": 1},
      {"code": "desplazamientos", "name": "Desplazamientos", "weight": 1},
      {"code": "tactica", "name": "Táctica y posición", "weight": 0.5}
    ],
    "indicators": [
      {"code": "knee_flex", "name": "Flexión de piernas", "area": "biomecanica", "metric": "knee_flexion_p90",
       "scale": {"type": "higher", "poor": 15, "good": 35, "excellent": 50}, "weight": 1, "impact": 4,
       "issue": "Juegas con las piernas poco flexionadas", "strength": "Buena flexión de piernas"},
      {"code": "base_width", "name": "Base de apoyo", "area": "biomecanica", "metric": "stance_width_ratio",
       "scale": {"type": "range", "min": 1.3, "max": 2.0, "tolerance": 0.5}, "weight": 1, "impact": 3,
       "issue": "Base de apoyo demasiado estrecha o demasiado abierta", "strength": "Buena base de apoyo"},
      {"code": "balance", "name": "Equilibrio", "area": "biomecanica", "metric": "balance_offset",
       "scale": {"type": "lower", "excellent": 0.05, "good": 0.12, "poor": 0.3}, "weight": 1, "impact": 4,
       "issue": "El peso se sale de tu base de apoyo", "strength": "Buen equilibrio"},
      {"code": "trunk", "name": "Estabilidad del tronco", "area": "biomecanica", "metric": "trunk_lean_mean",
       "scale": {"type": "range", "min": 0, "max": 15, "tolerance": 15}, "weight": 0.5, "impact": 2,
       "issue": "Tronco demasiado inclinado", "strength": "Tronco estable"},
      {"code": "shoulder_turn", "name": "Giro de hombros", "area": "tecnica", "metric": "shoulder_turn_p90",
       "scale": {"type": "higher", "poor": 15, "good": 35, "excellent": 55}, "weight": 1, "impact": 4,
       "issue": "Poco giro de hombros al preparar el golpe", "strength": "Buena rotación de hombros"},
      {"code": "mobility", "name": "Movilidad", "area": "desplazamientos", "metric": "movement_m_per_min",
       "scale": {"type": "higher", "poor": 10, "good": 25, "excellent": 40}, "weight": 1, "impact": 3,
       "issue": "Te mueves poco: llegas tarde a la bola", "strength": "Buena movilidad"}
    ],
    "rules": {"focusCount": 2, "weeks": 2, "reevaluateAfterDays": 14, "strengthMin": 7.5, "issueMax": 6}
  }$json$::jsonb
from public.sports s where s.code = 'padel'
on conflict (sport_id, version) do nothing;

insert into public.vision_exercises (sport_id, code, name, description, targets, level_min, level_max, min_age, equipment, minutes, difficulty, status)
select s.id, e.code, e.name, e.description, e.targets, e.level_min, e.level_max, e.min_age, e.equipment, e.minutes, e.difficulty, 'active'
from public.sports s,
(values
  ('sombra_flexion', 'Sombra de golpes con piernas flexionadas', 'Golpes sin bola (derecha, revés, volea) manteniendo las rodillas flexionadas y la espalda recta. 3 series de 10 golpes por lado, con 30 s de descanso.', array['knee_flex','balance'], 0, 7, 6, null, 10, 1),
  ('split_step_salida', 'Split-step y salida', 'Pequeño salto con apoyo simultáneo de los dos pies justo cuando el rival golpea, y salida explosiva hacia el lado que indique el compañero. 4 series de 8 salidas.', array['knee_flex','mobility'], 0, 7, 8, 'Un compañero que indique la dirección', 10, 2),
  ('desplazamiento_lateral', 'Desplazamientos laterales con paso cruzado', 'Recorrer el ancho de la pista con pasos laterales y, en los dos últimos metros, paso cruzado para llegar a la bola. Recuperar al centro siempre de cara a la red. 6 recorridos.', array['mobility','balance'], 0, 7, 6, 'Conos', 10, 2),
  ('abanico_conos', 'Abanico de conos', 'Seis conos en abanico alrededor de la posición de partida. Ir a cada cono, hacer el gesto del golpe y volver al centro. 3 series con 1 min de descanso.', array['mobility'], 1, 7, 8, '6 conos', 12, 3),
  ('base_marcada', 'Golpeo con base de apoyo marcada', 'Marcar en el suelo dos líneas a la anchura de los hombros más medio pie. Golpear bolas lanzadas por el compañero con los pies sobre las marcas. 3 series de 12 bolas.', array['base_width','balance'], 0, 7, 6, 'Cinta o tiza, cesta de bolas', 15, 2),
  ('equilibrio_una_pierna', 'Equilibrio a una pierna con sombra', 'Sobre un pie, rodilla ligeramente flexionada, hacer el gesto de derecha y revés sin perder el equilibrio. 3 series de 30 s por pierna.', array['balance','trunk'], 0, 7, 8, null, 8, 2),
  ('giro_hombros_pala', 'Giro de hombros con la pala en la espalda', 'Pala horizontal apoyada en los hombros por detrás. Girar el tronco hasta que la pala apunte a la pared lateral y volver, con la cadera estable. 3 series de 12 giros por lado.', array['shoulder_turn'], 0, 7, 6, 'Pala', 8, 1),
  ('preparacion_temprana', 'Preparación temprana antes del bote', 'El compañero lanza bolas; la pala debe estar atrás y los hombros girados antes de que la bola bote. 4 series de 10 bolas, alternando derecha y revés.', array['shoulder_turn'], 1, 7, 8, 'Compañero o cesta de bolas', 15, 3),
  ('volea_tronco_estable', 'Voleas con tronco estable', 'Voleas suaves contra el cristal o con el compañero, manteniendo el tronco recto y el peso sobre la base. 3 series de 1 min.', array['trunk','balance'], 1, 7, 8, 'Compañero o pared', 10, 2),
  ('saltos_reactivos', 'Saltos reactivos y recuperación', 'Saltos laterales sobre una línea con caída amortiguada (rodillas flexionadas) y, a la señal, sprint de 3 m y vuelta. 4 series de 20 s.', array['mobility','knee_flex'], 2, 7, 12, null, 10, 4)
) as e(code, name, description, targets, level_min, level_max, min_age, equipment, minutes, difficulty)
where s.code = 'padel'
on conflict (code) do nothing;
