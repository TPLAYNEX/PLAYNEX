-- PLAYNEX Vision · memoria de metodología, golpes por familias, global/borrador y entrenadores
--
-- 1) Golpes: familia (ataque, defensa, transición), orden y activo. Nuevos golpes en borrador.
--    Los golpes antiguos que se sustituyen (derecha, revés, globo, salida/bajada de pared, resto)
--    quedan inactivos para no romper los análisis ya hechos.
-- 2) Memoria de metodología (vision_knowledge): de aquí salen las explicaciones del análisis
--    («cómo mejorarlo») y las respuestas de «¿Quieres aprender hoy?». Borrador editable.
-- 3) Preguntas de «¿Quieres aprender hoy?» (vision_questions): las que no encuentran respuesta
--    le sirven al equipo técnico para completar la memoria.
-- 4) Cada vídeo indica si cuenta en la evaluación global o se queda en borrador.
-- 5) Entrenadores y clubes: el jugador vincula a su entrenador; el entrenador sube la
--    metodología personalizada (texto y archivos) a ese jugador.
-- 6) Posición 3D en el impacto (coordenadas en metros de MediaPipe).

-- 1) Golpes ------------------------------------------------------------------------------------
alter table public.vision_stroke_guides
  add column category text not null default 'other' check (category in ('attack', 'defense', 'transition', 'other')),
  add column sort integer not null default 100,
  add column active boolean not null default true;

update public.vision_stroke_guides set active = false, category = 'other'
  where stroke in ('derecha', 'reves', 'globo', 'salida_pared', 'bajada_pared', 'resto');

-- Los golpes que ya existen conservan lo que haya editado el equipo técnico (updated_by no nulo).
insert into public.vision_stroke_guides as g (sport_id, stroke, name, category, sort, required_view, optional_views, steps, positions)
select s.id, x.stroke, x.name, x.category, x.sort, x.required_view::public.vision_camera_view, x.optional_views, x.steps, x.positions
from public.sports s
cross join (values
  ('volea_derecha', 'Volea de derecha', 'attack', 1, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Posición", "detail": "A 2–3 m de la red, rodillas flexionadas y pala alta delante del pecho."}, {"title": "Split-step", "detail": "Pequeño salto de ajuste justo cuando el rival golpea."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el lado de derecha sin llevar la pala atrás; la cabeza de la pala por encima de la muñeca."}, {"title": "Paso hacia la pelota", "detail": "Paso adelante con el pie contrario al golpe (en el revés, el del lado de la pala) para golpear delante del cuerpo."}, {"title": "Impacto", "detail": "Golpe corto y firme, cara de la pala algo abierta (cortado), por delante del cuerpo."}, {"title": "Recuperación", "detail": "Sin terminación larga: pala alta otra vez y vuelve a tu posición de red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Preparación corta: la pala no pasa de la línea de los hombros.", "topic": "preparacion-corta"}, {"phase": "Impacto", "cue": "Rodillas flexionadas, sobre todo en pelotas bajas", "metric": "contact_knee_flexion", "min": 15, "max": 50}, {"phase": "Impacto", "cue": "Impacto entre pecho y hombros, delante del cuerpo", "metric": "contact_height", "min": -0.7, "max": 0.4}, {"phase": "Impacto", "cue": "Codo flexionado y firme", "metric": "contact_elbow_angle", "min": 90, "max": 155}, {"phase": "Impacto", "cue": "Tronco ligeramente adelantado", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('volea_reves', 'Volea de revés', 'attack', 2, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Posición", "detail": "A 2–3 m de la red, rodillas flexionadas y pala alta delante del pecho."}, {"title": "Split-step", "detail": "Pequeño salto de ajuste justo cuando el rival golpea."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el lado de revés sin llevar la pala atrás; la cabeza de la pala por encima de la muñeca."}, {"title": "Paso hacia la pelota", "detail": "Paso adelante con el pie contrario al golpe (en el revés, el del lado de la pala) para golpear delante del cuerpo."}, {"title": "Impacto", "detail": "Golpe corto y firme, cara de la pala algo abierta (cortado), por delante del cuerpo."}, {"title": "Recuperación", "detail": "Sin terminación larga: pala alta otra vez y vuelve a tu posición de red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Preparación corta: la pala no pasa de la línea de los hombros.", "topic": "preparacion-corta"}, {"phase": "Impacto", "cue": "Rodillas flexionadas, sobre todo en pelotas bajas", "metric": "contact_knee_flexion", "min": 15, "max": 50}, {"phase": "Impacto", "cue": "Impacto entre pecho y hombros, delante del cuerpo", "metric": "contact_height", "min": -0.7, "max": 0.4}, {"phase": "Impacto", "cue": "Brazo firme y algo extendido", "metric": "contact_elbow_angle", "min": 100, "max": 165}, {"phase": "Impacto", "cue": "Tronco ligeramente adelantado", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('remate', 'Remate', 'attack', 3, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Lectura del globo", "detail": "Decide pronto si el globo permite rematar."}, {"title": "Desplazamiento", "detail": "Coloca el cuerpo detrás de la pelota con pasos laterales, de perfil."}, {"title": "Preparación", "detail": "Pala detrás de la espalda, codo alto, brazo libre señalando la pelota y peso en la pierna de atrás."}, {"title": "Impacto", "detail": "Golpea en el punto más alto que alcances, brazo totalmente extendido y por delante del cuerpo."}, {"title": "Transferencia", "detail": "Pasa el peso adelante y rota el tronco con fuerza."}, {"title": "Terminación", "detail": "La pala termina bajando hacia el lado contrario."}]'::jsonb, '[{"phase": "Preparación", "cue": "Codo alto y brazo libre apuntando a la pelota.", "topic": "codo-alto"}, {"phase": "Impacto", "cue": "Impacto en el punto más alto", "metric": "contact_height", "min": 0.85, "max": 1.6}, {"phase": "Impacto", "cue": "Brazo totalmente extendido", "metric": "contact_elbow_angle", "min": 150, "max": 180}, {"phase": "Impacto", "cue": "Piernas empujando (flexión ligera)", "metric": "contact_knee_flexion", "min": 0, "max": 35}]'::jsonb),
  ('vibora', 'Víbora', 'attack', 4, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Lectura del globo", "detail": "Globo algo más bajo o lateral que para la bandeja."}, {"title": "Desplazamiento", "detail": "Retrocede de perfil, más girado que en la bandeja."}, {"title": "Preparación", "detail": "Pala alta y atrás, hombros muy girados; brazo libre apuntando a la pelota."}, {"title": "Impacto", "detail": "Golpea al lado del cuerpo, entre hombro y cabeza, con un corte lateral rápido y la muñeca acompañando."}, {"title": "Terminación", "detail": "Acompaña cruzando hacia el lado contrario, rotando el tronco."}, {"title": "Recuperación", "detail": "Vuelve hacia la red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Mayor giro de hombros que en la bandeja.", "topic": "perfil-brazo-libre"}, {"phase": "Impacto", "cue": "Impacto entre hombros y por encima de la cabeza", "metric": "contact_height", "min": 0.2, "max": 0.95}, {"phase": "Impacto", "cue": "Brazo más extendido que en la bandeja", "metric": "contact_elbow_angle", "min": 130, "max": 175}, {"phase": "Impacto", "cue": "Impacto al lado del cuerpo", "metric": "contact_lateral", "min": 0.6, "max": 1.8}, {"phase": "Impacto", "cue": "Piernas algo flexionadas", "metric": "contact_knee_flexion", "min": 5, "max": 40}]'::jsonb),
  ('derecha_plana', 'Derecha plana (sin pared)', 'defense', 5, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Posición de espera", "detail": "Pies a la anchura de los hombros, rodillas flexionadas, pala delante y peso en la parte delantera de los pies."}, {"title": "Split-step y lectura", "detail": "Salto de ajuste al golpe del rival; decide pronto que la pelota no llegará a la pared."}, {"title": "Preparación temprana", "detail": "Gira hombros y cadera hacia el lado de derecha mientras te desplazas, con la pala a la altura de la pelota."}, {"title": "Colocación", "detail": "Pasos cortos para dejar la pelota al lado y por delante del cuerpo."}, {"title": "Impacto", "detail": "Golpea a través de la pelota, cara de la pala recta, buscando una trayectoria tensa y baja."}, {"title": "Terminación", "detail": "Acompaña hacia delante, en dirección al objetivo."}, {"title": "Recuperación", "detail": "Vuelve a la posición de espera."}]'::jsonb, '[{"phase": "Preparación", "cue": "Hombros girados de perfil a la red antes del bote.", "topic": "giro-hombros"}, {"phase": "Impacto", "cue": "Rodillas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 20, "max": 55}, {"phase": "Impacto", "cue": "Pelota entre cadera y pecho", "metric": "contact_height", "min": -1.2, "max": -0.3}, {"phase": "Impacto", "cue": "Brazo semiextendido", "metric": "contact_elbow_angle", "min": 100, "max": 165}, {"phase": "Impacto", "cue": "Tronco estable, sin inclinarse de lado", "metric": "contact_trunk_lean", "min": 0, "max": 25}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo, al lado y por delante", "metric": "contact_lateral", "min": 0.5, "max": 1.6}]'::jsonb),
  ('derecha_liftada', 'Derecha liftada (sin pared)', 'defense', 6, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Posición de espera", "detail": "Pies a la anchura de los hombros, rodillas flexionadas, pala delante y peso en la parte delantera de los pies."}, {"title": "Split-step y lectura", "detail": "Salto de ajuste al golpe del rival; decide pronto que la pelota no llegará a la pared."}, {"title": "Preparación temprana", "detail": "Gira hombros y cadera hacia el lado de derecha mientras te desplazas, con la pala por debajo de la altura de la pelota."}, {"title": "Colocación", "detail": "Pasos cortos para dejar la pelota al lado y por delante del cuerpo."}, {"title": "Impacto", "detail": "Golpea de abajo arriba cepillando la pelota para darle efecto liftado; trayectoria más alta que bota y sube."}, {"title": "Terminación", "detail": "Termina con la pala alta, por encima del hombro contrario."}, {"title": "Recuperación", "detail": "Vuelve a la posición de espera."}]'::jsonb, '[{"phase": "Preparación", "cue": "Hombros girados de perfil a la red antes del bote.", "topic": "giro-hombros"}, {"phase": "Terminación", "cue": "La pala termina alta, de abajo arriba.", "topic": "terminacion-alta"}, {"phase": "Impacto", "cue": "Rodillas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 25, "max": 60}, {"phase": "Impacto", "cue": "Pelota entre cadera y pecho", "metric": "contact_height", "min": -1.3, "max": -0.4}, {"phase": "Impacto", "cue": "Brazo semiextendido", "metric": "contact_elbow_angle", "min": 100, "max": 165}, {"phase": "Impacto", "cue": "Tronco estable, sin inclinarse de lado", "metric": "contact_trunk_lean", "min": 0, "max": 25}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo, al lado y por delante", "metric": "contact_lateral", "min": 0.5, "max": 1.6}]'::jsonb),
  ('reves_plano', 'Revés plano (sin pared)', 'defense', 7, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Posición de espera", "detail": "Pies a la anchura de los hombros, rodillas flexionadas, pala delante y peso en la parte delantera de los pies."}, {"title": "Split-step y lectura", "detail": "Salto de ajuste al golpe del rival; decide pronto que la pelota no llegará a la pared."}, {"title": "Preparación temprana", "detail": "Gira hombros y cadera hacia el lado de revés mientras te desplazas, con la pala a la altura de la pelota. En el revés ayúdate de la mano libre."}, {"title": "Colocación", "detail": "Pasos cortos para dejar la pelota al lado y por delante del cuerpo."}, {"title": "Impacto", "detail": "Golpea a través de la pelota, cara de la pala recta, buscando una trayectoria tensa y baja."}, {"title": "Terminación", "detail": "Acompaña hacia delante, en dirección al objetivo."}, {"title": "Recuperación", "detail": "Vuelve a la posición de espera."}]'::jsonb, '[{"phase": "Preparación", "cue": "Hombros girados de perfil a la red antes del bote.", "topic": "giro-hombros"}, {"phase": "Impacto", "cue": "Rodillas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 20, "max": 55}, {"phase": "Impacto", "cue": "Pelota entre cadera y pecho", "metric": "contact_height", "min": -1.2, "max": -0.3}, {"phase": "Impacto", "cue": "Brazo casi extendido", "metric": "contact_elbow_angle", "min": 120, "max": 175}, {"phase": "Impacto", "cue": "Tronco estable, sin inclinarse de lado", "metric": "contact_trunk_lean", "min": 0, "max": 25}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo, al lado y por delante", "metric": "contact_lateral", "min": 0.5, "max": 1.6}]'::jsonb),
  ('reves_liftado', 'Revés liftado (sin pared)', 'defense', 8, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Posición de espera", "detail": "Pies a la anchura de los hombros, rodillas flexionadas, pala delante y peso en la parte delantera de los pies."}, {"title": "Split-step y lectura", "detail": "Salto de ajuste al golpe del rival; decide pronto que la pelota no llegará a la pared."}, {"title": "Preparación temprana", "detail": "Gira hombros y cadera hacia el lado de revés mientras te desplazas, con la pala por debajo de la altura de la pelota. En el revés ayúdate de la mano libre."}, {"title": "Colocación", "detail": "Pasos cortos para dejar la pelota al lado y por delante del cuerpo."}, {"title": "Impacto", "detail": "Golpea de abajo arriba cepillando la pelota para darle efecto liftado; trayectoria más alta que bota y sube."}, {"title": "Terminación", "detail": "Termina con la pala alta, por encima del hombro contrario."}, {"title": "Recuperación", "detail": "Vuelve a la posición de espera."}]'::jsonb, '[{"phase": "Preparación", "cue": "Hombros girados de perfil a la red antes del bote.", "topic": "giro-hombros"}, {"phase": "Terminación", "cue": "La pala termina alta, de abajo arriba.", "topic": "terminacion-alta"}, {"phase": "Impacto", "cue": "Rodillas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 25, "max": 60}, {"phase": "Impacto", "cue": "Pelota entre cadera y pecho", "metric": "contact_height", "min": -1.3, "max": -0.4}, {"phase": "Impacto", "cue": "Brazo casi extendido", "metric": "contact_elbow_angle", "min": 120, "max": 175}, {"phase": "Impacto", "cue": "Tronco estable, sin inclinarse de lado", "metric": "contact_trunk_lean", "min": 0, "max": 25}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo, al lado y por delante", "metric": "contact_lateral", "min": 0.5, "max": 1.6}]'::jsonb),
  ('salida_pared_derecha', 'Salida de pared de derecha', 'defense', 9, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota bota y rebota en la pared de fondo. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el derecha, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('salida_pared_reves', 'Salida de pared de revés', 'defense', 10, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota bota y rebota en la pared de fondo. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el revés, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('doble_pared_abierta_derecha', 'Doble pared abierta de derecha', 'defense', 11, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota toca la pared de fondo y después la lateral, y se abre hacia el centro. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el derecha, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('doble_pared_abierta_reves', 'Doble pared abierta de revés', 'defense', 12, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota toca la pared de fondo y después la lateral, y se abre hacia el centro. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el revés, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('doble_pared_cerrada_derecha', 'Doble pared cerrada de derecha', 'defense', 13, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota toca primero la lateral y después la de fondo, y sale hacia ti. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el derecha, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('doble_pared_cerrada_reves', 'Doble pared cerrada de revés', 'defense', 14, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota toca primero la lateral y después la de fondo, y sale hacia ti. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el revés, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('pared_lateral_derecha', 'Pared lateral de derecha', 'defense', 15, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota rebota en la pared lateral y sale hacia el centro de la pista. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el derecha, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('pared_lateral_reves', 'Pared lateral de revés', 'defense', 16, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "La pelota rebota en la pared lateral y sale hacia el centro de la pista. Léela pronto para calcular por dónde saldrá."}, {"title": "Colocación", "detail": "Colócate de perfil para el revés, sin pegarte al cristal y dejando espacio para que la pelota salga."}, {"title": "Acompañar la pelota", "detail": "Acompaña su salida con pasos cortos; espera a que pierda velocidad y caiga."}, {"title": "Preparación", "detail": "Pala preparada baja y atrás mientras la pelota sale de la pared."}, {"title": "Impacto", "detail": "Golpea por delante del cuerpo con las piernas muy flexionadas; prioriza el control (globo o pelota baja al medio)."}, {"title": "Recuperación", "detail": "Vuelve a tu posición de fondo mirando a los rivales."}]'::jsonb, '[{"phase": "Lectura", "cue": "Lee el rebote y deja distancia con la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Piernas muy flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 70}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Pelota separada del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('globo_derecha', 'Globo de derecha', 'defense', 17, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Elige el globo cuando los rivales están en la red y tú tienes tiempo."}, {"title": "Preparación", "detail": "Gira los hombros como en el derecha, con la pala más baja que la pelota."}, {"title": "Flexión", "detail": "Flexiona bien las piernas para bajar a la pelota."}, {"title": "Impacto", "detail": "Golpea por debajo de la pelota con la cara de la pala abierta, por delante del cuerpo."}, {"title": "Terminación alta", "detail": "Acompaña hacia arriba: la pala termina por encima de la cabeza."}, {"title": "Subir a la red", "detail": "Aprovecha el tiempo que da el globo para avanzar."}]'::jsonb, '[{"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Piernas bien flexionadas", "metric": "contact_knee_flexion", "min": 25, "max": 65}, {"phase": "Terminación", "cue": "La pala termina por encima de la cabeza.", "topic": "terminacion-alta"}, {"phase": "Impacto", "cue": "Tronco erguido", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('globo_reves', 'Globo de revés', 'defense', 18, 'back', array['side', 'front']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Elige el globo cuando los rivales están en la red y tú tienes tiempo."}, {"title": "Preparación", "detail": "Gira los hombros como en el revés, con la pala más baja que la pelota."}, {"title": "Flexión", "detail": "Flexiona bien las piernas para bajar a la pelota."}, {"title": "Impacto", "detail": "Golpea por debajo de la pelota con la cara de la pala abierta, por delante del cuerpo."}, {"title": "Terminación alta", "detail": "Acompaña hacia arriba: la pala termina por encima de la cabeza."}, {"title": "Subir a la red", "detail": "Aprovecha el tiempo que da el globo para avanzar."}]'::jsonb, '[{"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.5}, {"phase": "Impacto", "cue": "Piernas bien flexionadas", "metric": "contact_knee_flexion", "min": 25, "max": 65}, {"phase": "Terminación", "cue": "La pala termina por encima de la cabeza.", "topic": "terminacion-alta"}, {"phase": "Impacto", "cue": "Tronco erguido", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('saque', 'Saque', 'transition', 19, 'side', array['back']::public.vision_camera_view[], '[{"title": "Posición", "detail": "Detrás de la línea de saque, de perfil y con los pies quietos."}, {"title": "Bote", "detail": "Bota la pelota delante y al lado del cuerpo."}, {"title": "Preparación", "detail": "Pala atrás mientras la pelota sube."}, {"title": "Impacto", "detail": "Golpea a la altura de la cintura o por debajo (regla), por delante del cuerpo."}, {"title": "Terminación", "detail": "Acompaña hacia el objetivo."}, {"title": "Subir a la red", "detail": "Avanza a la red tras el saque."}]'::jsonb, '[{"phase": "Preparación", "cue": "Pies quietos y cuerpo de perfil antes de botar.", "topic": "pies-quietos"}, {"phase": "Impacto", "cue": "Impacto a la altura de la cintura o por debajo", "metric": "contact_height", "min": -1.5, "max": -0.8}, {"phase": "Impacto", "cue": "Rodillas flexionadas", "metric": "contact_knee_flexion", "min": 15, "max": 50}, {"phase": "Impacto", "cue": "Tronco estable", "metric": "contact_trunk_lean", "min": 0, "max": 20}]'::jsonb),
  ('chiquita_derecha', 'Chiquita de derecha (sin pared)', 'transition', 20, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Los rivales están en la red: busca sus pies. Pelota baja que llega antes de la pared."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el derecha con una preparación corta y la pala baja."}, {"title": "Flexión", "detail": "Baja con las piernas, no con la espalda."}, {"title": "Impacto", "detail": "Golpe suave y controlado, cara de la pala algo abierta, para que la pelota pase baja y caiga a los pies del rival."}, {"title": "Terminación", "detail": "Acompaña poco y hacia el objetivo."}, {"title": "Avanzar", "detail": "Aprovecha la chiquita para ganar la red con tu compañero."}]'::jsonb, '[{"phase": "Impacto", "cue": "Golpe suave que pasa baja por encima de la red.", "topic": "chiquita-altura"}, {"phase": "Impacto", "cue": "Piernas flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 65}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('chiquita_pared_derecha', 'Chiquita de derecha con pared', 'transition', 21, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Los rivales están en la red: busca sus pies. Espera a que la pelota salga de la pared y caiga."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el derecha con una preparación corta y la pala baja."}, {"title": "Flexión", "detail": "Baja con las piernas, no con la espalda."}, {"title": "Impacto", "detail": "Golpe suave y controlado, cara de la pala algo abierta, para que la pelota pase baja y caiga a los pies del rival."}, {"title": "Terminación", "detail": "Acompaña poco y hacia el objetivo."}, {"title": "Avanzar", "detail": "Aprovecha la chiquita para ganar la red con tu compañero."}]'::jsonb, '[{"phase": "Impacto", "cue": "Golpe suave que pasa baja por encima de la red.", "topic": "chiquita-altura"}, {"phase": "Impacto", "cue": "Piernas flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 65}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}, {"phase": "Lectura", "cue": "Deja salir la pelota de la pared.", "topic": "lectura-pared"}]'::jsonb),
  ('chiquita_reves', 'Chiquita de revés (sin pared)', 'transition', 22, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Los rivales están en la red: busca sus pies. Pelota baja que llega antes de la pared."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el revés con una preparación corta y la pala baja."}, {"title": "Flexión", "detail": "Baja con las piernas, no con la espalda."}, {"title": "Impacto", "detail": "Golpe suave y controlado, cara de la pala algo abierta, para que la pelota pase baja y caiga a los pies del rival."}, {"title": "Terminación", "detail": "Acompaña poco y hacia el objetivo."}, {"title": "Avanzar", "detail": "Aprovecha la chiquita para ganar la red con tu compañero."}]'::jsonb, '[{"phase": "Impacto", "cue": "Golpe suave que pasa baja por encima de la red.", "topic": "chiquita-altura"}, {"phase": "Impacto", "cue": "Piernas flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 65}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}]'::jsonb),
  ('chiquita_pared_reves', 'Chiquita de revés con pared', 'transition', 23, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Los rivales están en la red: busca sus pies. Espera a que la pelota salga de la pared y caiga."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el revés con una preparación corta y la pala baja."}, {"title": "Flexión", "detail": "Baja con las piernas, no con la espalda."}, {"title": "Impacto", "detail": "Golpe suave y controlado, cara de la pala algo abierta, para que la pelota pase baja y caiga a los pies del rival."}, {"title": "Terminación", "detail": "Acompaña poco y hacia el objetivo."}, {"title": "Avanzar", "detail": "Aprovecha la chiquita para ganar la red con tu compañero."}]'::jsonb, '[{"phase": "Impacto", "cue": "Golpe suave que pasa baja por encima de la red.", "topic": "chiquita-altura"}, {"phase": "Impacto", "cue": "Piernas flexionadas", "metric": "contact_knee_flexion", "min": 30, "max": 65}, {"phase": "Impacto", "cue": "Impacto bajo, por debajo de la cintura", "metric": "contact_height", "min": -1.4, "max": -0.6}, {"phase": "Impacto", "cue": "Tronco controlado", "metric": "contact_trunk_lean", "min": 0, "max": 30}, {"phase": "Lectura", "cue": "Deja salir la pelota de la pared.", "topic": "lectura-pared"}]'::jsonb),
  ('bajada_pared_derecha', 'Bajada de pared de derecha', 'transition', 24, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Pelota alta que rebota en el fondo y sale con altura."}, {"title": "Colocación", "detail": "Ponte de perfil para el derecha y deja que la pelota salga de la pared."}, {"title": "Preparación", "detail": "Pala alta y atrás, como para una bandeja."}, {"title": "Impacto", "detail": "Golpea por delante, por encima de la cintura, con fuerza hacia abajo y hacia delante."}, {"title": "Terminación", "detail": "Acompaña hacia delante y abajo."}, {"title": "Avanzar", "detail": "Si el golpe ha sido bueno, gana la red."}]'::jsonb, '[{"phase": "Lectura", "cue": "Deja que la pelota salga de la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Impacto entre pecho y cabeza", "metric": "contact_height", "min": -0.3, "max": 0.7}, {"phase": "Impacto", "cue": "Brazo extendido", "metric": "contact_elbow_angle", "min": 120, "max": 175}, {"phase": "Impacto", "cue": "Piernas algo flexionadas", "metric": "contact_knee_flexion", "min": 10, "max": 45}]'::jsonb),
  ('bajada_pared_reves', 'Bajada de pared de revés', 'transition', 25, 'back', array['side']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Pelota alta que rebota en el fondo y sale con altura."}, {"title": "Colocación", "detail": "Ponte de perfil para el revés y deja que la pelota salga de la pared."}, {"title": "Preparación", "detail": "Pala alta y atrás, como para una bandeja."}, {"title": "Impacto", "detail": "Golpea por delante, por encima de la cintura, con fuerza hacia abajo y hacia delante."}, {"title": "Terminación", "detail": "Acompaña hacia delante y abajo."}, {"title": "Avanzar", "detail": "Si el golpe ha sido bueno, gana la red."}]'::jsonb, '[{"phase": "Lectura", "cue": "Deja que la pelota salga de la pared.", "topic": "lectura-pared"}, {"phase": "Impacto", "cue": "Impacto entre pecho y cabeza", "metric": "contact_height", "min": -0.3, "max": 0.7}, {"phase": "Impacto", "cue": "Brazo extendido", "metric": "contact_elbow_angle", "min": 120, "max": 175}, {"phase": "Impacto", "cue": "Piernas algo flexionadas", "metric": "contact_knee_flexion", "min": 10, "max": 45}]'::jsonb),
  ('rulo', 'Rulo', 'transition', 26, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Lectura del globo", "detail": "Globo que no permite rematar plano con seguridad."}, {"title": "Desplazamiento", "detail": "Colócate de perfil detrás de la pelota."}, {"title": "Preparación", "detail": "Pala detrás de la cabeza, codo alto y brazo libre señalando la pelota."}, {"title": "Impacto", "detail": "Golpea por encima de la cabeza de abajo arriba y de izquierda a derecha (diestros) para dar efecto liftado."}, {"title": "Terminación", "detail": "La pala termina por el lado contrario, rotando el tronco."}, {"title": "Recuperación", "detail": "Recupera la red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Codo alto y brazo libre apuntando a la pelota.", "topic": "codo-alto"}, {"phase": "Impacto", "cue": "Impacto alto por encima de la cabeza", "metric": "contact_height", "min": 0.7, "max": 1.5}, {"phase": "Impacto", "cue": "Brazo casi extendido", "metric": "contact_elbow_angle", "min": 140, "max": 180}, {"phase": "Impacto", "cue": "Piernas algo flexionadas", "metric": "contact_knee_flexion", "min": 0, "max": 35}]'::jsonb),
  ('bandeja', 'Bandeja', 'transition', 27, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Lectura del globo", "detail": "Reconoce el globo pronto y gira el cuerpo de perfil."}, {"title": "Desplazamiento", "detail": "Retrocede con pasos laterales o cruzados, sin dar la espalda a la red."}, {"title": "Preparación", "detail": "Pala alta detrás de la cabeza, codo a la altura del hombro y brazo libre señalando la pelota."}, {"title": "Impacto", "detail": "Golpea a la altura de la cabeza o algo por encima, por delante y al lado del hombro, con la cara de la pala abierta (cortado)."}, {"title": "Terminación", "detail": "El brazo acompaña hacia delante y hacia el lado contrario, sin bajar de golpe."}, {"title": "Recuperar la red", "detail": "Avanza enseguida para volver a la posición de red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Cuerpo de perfil y brazo libre apuntando a la pelota.", "topic": "perfil-brazo-libre"}, {"phase": "Impacto", "cue": "Impacto por encima de la cabeza pero sin estirar del todo", "metric": "contact_height", "min": 0.4, "max": 1.0}, {"phase": "Impacto", "cue": "Codo sin bloquear", "metric": "contact_elbow_angle", "min": 115, "max": 165}, {"phase": "Impacto", "cue": "Piernas algo flexionadas para controlar", "metric": "contact_knee_flexion", "min": 5, "max": 40}, {"phase": "Impacto", "cue": "Tronco controlado, sin echarse atrás", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('gancho', 'Gancho', 'transition', 28, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Lectura", "detail": "Pelota alta y algo lateral cuando estás en la red o volviendo a ella."}, {"title": "Colocación", "detail": "De perfil, con el brazo libre apuntando a la pelota."}, {"title": "Preparación", "detail": "Pala alta al lado de la cabeza, sin llevarla tan atrás como en el remate."}, {"title": "Impacto", "detail": "Golpea al lado de la cabeza con un movimiento envolvente, cortando la pelota hacia abajo y al lado."}, {"title": "Terminación", "detail": "Acompaña cruzando por delante del cuerpo."}, {"title": "Recuperación", "detail": "Mantén la posición de red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Cuerpo de perfil y brazo libre apuntando a la pelota.", "topic": "perfil-brazo-libre"}, {"phase": "Impacto", "cue": "Impacto a la altura de la cabeza", "metric": "contact_height", "min": 0.3, "max": 0.9}, {"phase": "Impacto", "cue": "Brazo semiextendido", "metric": "contact_elbow_angle", "min": 120, "max": 170}, {"phase": "Impacto", "cue": "Impacto al lado del cuerpo", "metric": "contact_lateral", "min": 0.5, "max": 1.6}]'::jsonb),
  ('volea_transicion_derecha', 'Volea de derecha de transición', 'transition', 29, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Posición", "detail": "Desde la zona intermedia, tras avanzar, rodillas flexionadas y pala alta delante del pecho."}, {"title": "Split-step", "detail": "Pequeño salto de ajuste justo cuando el rival golpea."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el lado de derecha sin llevar la pala atrás; la cabeza de la pala por encima de la muñeca."}, {"title": "Paso hacia la pelota", "detail": "Paso adelante con el pie contrario al golpe (en el revés, el del lado de la pala) para golpear delante del cuerpo."}, {"title": "Impacto", "detail": "Pelota más baja que en la red: baja con las piernas, cara de la pala abierta y golpe de control a los pies o al fondo."}, {"title": "Recuperación", "detail": "Sin terminación larga: pala alta otra vez y sigue avanzando hacia la red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Preparación corta: la pala no pasa de la línea de los hombros.", "topic": "preparacion-corta"}, {"phase": "Impacto", "cue": "Piernas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 25, "max": 60}, {"phase": "Impacto", "cue": "Impacto entre cadera y pecho, delante del cuerpo", "metric": "contact_height", "min": -1.1, "max": 0.1}, {"phase": "Impacto", "cue": "Codo flexionado y firme", "metric": "contact_elbow_angle", "min": 90, "max": 155}, {"phase": "Impacto", "cue": "Tronco ligeramente adelantado", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb),
  ('volea_transicion_reves', 'Volea de revés de transición', 'transition', 30, 'side', array['back', 'front']::public.vision_camera_view[], '[{"title": "Posición", "detail": "Desde la zona intermedia, tras avanzar, rodillas flexionadas y pala alta delante del pecho."}, {"title": "Split-step", "detail": "Pequeño salto de ajuste justo cuando el rival golpea."}, {"title": "Preparación corta", "detail": "Gira los hombros hacia el lado de revés sin llevar la pala atrás; la cabeza de la pala por encima de la muñeca."}, {"title": "Paso hacia la pelota", "detail": "Paso adelante con el pie contrario al golpe (en el revés, el del lado de la pala) para golpear delante del cuerpo."}, {"title": "Impacto", "detail": "Pelota más baja que en la red: baja con las piernas, cara de la pala abierta y golpe de control a los pies o al fondo."}, {"title": "Recuperación", "detail": "Sin terminación larga: pala alta otra vez y sigue avanzando hacia la red."}]'::jsonb, '[{"phase": "Preparación", "cue": "Preparación corta: la pala no pasa de la línea de los hombros.", "topic": "preparacion-corta"}, {"phase": "Impacto", "cue": "Piernas flexionadas para bajar a la pelota", "metric": "contact_knee_flexion", "min": 25, "max": 60}, {"phase": "Impacto", "cue": "Impacto entre cadera y pecho, delante del cuerpo", "metric": "contact_height", "min": -1.1, "max": 0.1}, {"phase": "Impacto", "cue": "Codo flexionado y firme", "metric": "contact_elbow_angle", "min": 90, "max": 155}, {"phase": "Impacto", "cue": "Tronco ligeramente adelantado", "metric": "contact_trunk_lean", "min": 0, "max": 25}]'::jsonb)
) as x (stroke, name, category, sort, required_view, optional_views, steps, positions)
where s.code = 'padel'
on conflict (sport_id, stroke) do update set
  category = excluded.category,
  sort = excluded.sort,
  active = true,
  steps = case when g.updated_by is null then excluded.steps else g.steps end,
  positions = case when g.updated_by is null then excluded.positions else g.positions end;

-- 2) Memoria -----------------------------------------------------------------------------------
create table public.vision_knowledge (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9_-]{2,80}$'),
  title text not null check (char_length(title) between 2 and 160),
  category text not null check (category in ('general', 'improve', 'technique', 'faq')),
  metric text check (metric ~ '^[a-z0-9_]{2,60}$'),
  stroke_category text check (stroke_category in ('attack', 'defense', 'transition')),
  tags text[] not null default '{}',
  body text not null check (char_length(body) between 1 and 20000),
  status text not null default 'draft' check (status in ('draft', 'validated')),
  sort integer not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.vision_knowledge enable row level security;
create policy "vision_knowledge: lectura" on public.vision_knowledge for select to authenticated using (true);
create policy "vision_knowledge: soporte crea" on public.vision_knowledge for insert to authenticated with check ((select private.is_vision_staff()));
create policy "vision_knowledge: soporte edita" on public.vision_knowledge for update to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
create policy "vision_knowledge: soporte borra" on public.vision_knowledge for delete to authenticated using ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_knowledge to authenticated, service_role;
create trigger vision_knowledge_set_updated_at before update on public.vision_knowledge
  for each row execute function private.set_updated_at();

insert into public.vision_knowledge (slug, title, category, metric, stroke_category, tags, body, sort) values
  ('metodologia-general', 'La metodología PLAYNEX en pocas palabras', 'general', null, null, array['metodología', 'pilares', 'principios']::text[], 'La metodología PLAYNEX parte de una idea: cada golpe se construye con los mismos pilares, en este orden.

1. Lectura: saber pronto qué pelota viene (altura, efecto, si va a la pared).
2. Desplazamiento y colocación: llegar antes y quieto, con el cuerpo de perfil.
3. Preparación: corta y temprana; la pala lista antes del bote.
4. Impacto: siempre por delante del cuerpo, con las piernas haciendo el trabajo.
5. Terminación y recuperación: acompañar hacia el objetivo y volver a tu sitio.

Los golpes se agrupan en tres familias según la situación del punto: ataque, defensa y transición. Cada familia tiene su prioridad: en ataque, cerrar el punto con seguridad; en defensa, aguantar y devolver con control; en transición, pasar de defender a atacar ganando la red.', 1),
  ('familias-golpes', 'Ataque, defensa y transición', 'general', null, null, array['ataque', 'defensa', 'transición', 'familias', 'golpes']::text[], 'Ataque: golpes desde la red para ganar el punto o presionar. Volea de derecha y de revés, remate y víbora.

Defensa: golpes desde el fondo para aguantar el punto. Derecha y revés sin pared (planos y liftados), salidas de pared, dobles paredes abiertas y cerradas, pared lateral y globos.

Transición: golpes que te permiten pasar de defender a atacar o mantener la red. Saque, chiquitas con y sin pared, bajadas de pared, rulo, bandeja, gancho y voleas de transición.

En tu evaluación del jugador puedes ver y elegir tus análisis por familia; la evaluación global solo usa los que tú marcas.', 2),
  ('como-leer-analisis', 'Cómo leer tu análisis', 'general', null, null, array['leer', 'análisis', 'medido', 'estimado', 'no evaluable', 'fíjate', 'mejorar']::text[], 'Cada medida va marcada como:
• Medida: sale directamente del vídeo con buena visibilidad.
• Estimada: hay datos, pero la toma o la visibilidad no permiten medirla con precisión.
• No evaluable: no se puede saber desde este vídeo. Nunca se inventa.

En «Posición biomecánica» verás tu cuerpo en el momento del impacto y, punto por punto, tu dato frente al objetivo. «Bien» significa que estás dentro del rango; «A mejorar», que estás fuera; «Fíjate» es un detalle técnico que el vídeo no mide y conviene revisar tú.

Los rangos son orientativos y los revisa el equipo técnico.', 3),
  ('como-grabar', 'Cómo grabar para el análisis', 'general', null, null, array['grabar', 'vídeo', 'toma', 'cámara', 'trípode']::text[], '• Móvil en horizontal y quieto (mejor en trípode).
• El jugador entero en el encuadre, de la cabeza a los pies, durante todo el golpe.
• Cada golpe pide una toma obligatoria (de espaldas, de lado o de frente); las demás son opcionales y afinan las medidas.
• Mejor un solo tipo de golpe por vídeo, repetido varias veces.
• No hay duración ni calidad mínimas, pero con buena luz y buena resolución las medidas son más fiables.', 4),
  ('evaluacion-global', 'La evaluación global', 'general', null, null, array['global', 'borrador', 'evaluación', 'seleccionar']::text[], 'Cada análisis da una evaluación de ese vídeo. La evaluación global junta solo los análisis que tú has añadido al global, separados en ataque, defensa y transición.

Al terminar un análisis eliges si lo añades al global o lo dejas en borrador. Puedes cambiarlo cuando quieras desde tu evaluación del jugador. Así un vídeo malo o de prueba no estropea tu evaluación.', 5),
  ('plan-entrenamiento', 'Cómo se construye tu plan', 'general', null, null, array['plan', 'entrenamiento', 'ejercicios', 'objetivo']::text[], 'El plan se crea a partir de los análisis que añades al global. Toma las dos o tres prioridades con peor puntuación y te propone ejercicios para ellas. Cuando vuelves a analizarte, el plan se adapta: si has llegado al objetivo, cambia de prioridad; si avanzas, sigue; si no avanzas, cambia el ejercicio o lo hace más fácil.', 6),
  ('mejora-contact_knee_flexion-attack', 'Cómo mejorar la flexión de piernas (ataque)', 'improve', 'contact_knee_flexion', 'attack', array['flexión de piernas', 'ataque', 'mejorar']::text[], 'Qué es: la flexión de piernas en el momento del impacto.

Por qué importa: Las piernas son las que bajan el cuerpo a la pelota y las que generan la fuerza. Con poca flexión golpeas con la espalda y pierdes control; con demasiada, llegas tarde y te cuesta recuperar.

Cómo mejorarlo en los golpes de ataque:
• En la red, mantén siempre las rodillas flexionadas entre golpe y golpe: es tu posición de partida.
• Ejercicio: voleas a pelotas bajas lanzadas a los pies, bajando con las piernas y no con la espalda (3 series de 15).
• En el remate, flexiona para cargar y estira las piernas al golpear: la fuerza sale del suelo.', 7),
  ('mejora-contact_elbow_angle-attack', 'Cómo mejorar la ángulo del codo (ataque)', 'improve', 'contact_elbow_angle', 'attack', array['ángulo del codo', 'ataque', 'mejorar']::text[], 'Qué es: la ángulo del codo en el momento del impacto.

Por qué importa: El codo marca la distancia entre la pelota y el cuerpo. Muy cerrado: la pelota te come y golpeas encogido. Muy abierto o bloqueado: pierdes control y cargas el brazo.

Cómo mejorarlo en los golpes de ataque:
• En la volea, el codo va flexionado y firme por delante del cuerpo; no lo estires para buscar la pelota: muévete tú.
• En el remate, busca el brazo totalmente estirado en el punto más alto.
• Ejercicio: voleas contra pared a un metro, con el codo delante del cuerpo, 2 minutos seguidos.', 8),
  ('mejora-contact_height-attack', 'Cómo mejorar la altura del impacto (ataque)', 'improve', 'contact_height', 'attack', array['altura del impacto', 'ataque', 'mejorar']::text[], 'Qué es: la altura del impacto en el momento del impacto.

Por qué importa: Golpear a la altura correcta te deja controlar la dirección. Si impactas demasiado alto o demasiado bajo para ese golpe, normalmente es porque llegas tarde o no ajustas con las piernas.

Cómo mejorarlo en los golpes de ataque:
• En la volea, adelántate para golpear la pelota antes de que caiga: entre pecho y hombros es ideal.
• En el remate, colócate detrás de la pelota para golpearla en el punto más alto.
• Ejercicio: globos del entrenador y remate parado buscando el impacto arriba y delante.', 9),
  ('mejora-contact_trunk_lean-attack', 'Cómo mejorar la inclinación del tronco (ataque)', 'improve', 'contact_trunk_lean', 'attack', array['inclinación del tronco', 'ataque', 'mejorar']::text[], 'Qué es: la inclinación del tronco en el momento del impacto.

Por qué importa: El tronco debe ser una base estable. Si se inclina de lado o hacia atrás en el impacto, la pala cambia de ángulo y la pelota se va.

Cómo mejorarlo en los golpes de ataque:
• Tronco ligeramente adelantado en la volea; nunca hacia atrás.
• En el remate, el tronco rota con fuerza pero no se tumba de lado.
• Ejercicio: voleas con una pelota sujeta bajo la axila del brazo libre para mantener el tronco compacto.', 10),
  ('mejora-contact_lateral-attack', 'Cómo mejorar la separación de la pelota (ataque)', 'improve', 'contact_lateral', 'attack', array['separación de la pelota', 'ataque', 'mejorar']::text[], 'Qué es: la separación de la pelota en el momento del impacto.

Por qué importa: La pelota debe estar al lado y por delante, a la distancia de tu brazo con la pala. Demasiado pegada te encoge; demasiado lejos te obliga a estirarte.

Cómo mejorarlo en los golpes de ataque:
• En la víbora el impacto va al lado del cuerpo, no encima de la cabeza.
• Ajusta con pasos laterales pequeños antes de golpear.
• Ejercicio: víboras a pelota lanzada marcando con un cono la distancia lateral.', 11),
  ('mejora-contact_knee_flexion-defense', 'Cómo mejorar la flexión de piernas (defensa)', 'improve', 'contact_knee_flexion', 'defense', array['flexión de piernas', 'defensa', 'mejorar']::text[], 'Qué es: la flexión de piernas en el momento del impacto.

Por qué importa: Las piernas son las que bajan el cuerpo a la pelota y las que generan la fuerza. Con poca flexión golpeas con la espalda y pierdes control; con demasiada, llegas tarde y te cuesta recuperar.

Cómo mejorarlo en los golpes de defensa:
• En el fondo, baja con las piernas a todas las pelotas bajas; la espalda recta.
• Ejercicio: salidas de pared con una mano tocando la rodilla de delante en el impacto (10 por lado).
• Trabaja la fuerza de piernas: sentadillas y zancadas 2 veces por semana.', 12),
  ('mejora-contact_elbow_angle-defense', 'Cómo mejorar la ángulo del codo (defensa)', 'improve', 'contact_elbow_angle', 'defense', array['ángulo del codo', 'defensa', 'mejorar']::text[], 'Qué es: la ángulo del codo en el momento del impacto.

Por qué importa: El codo marca la distancia entre la pelota y el cuerpo. Muy cerrado: la pelota te come y golpeas encogido. Muy abierto o bloqueado: pierdes control y cargas el brazo.

Cómo mejorarlo en los golpes de defensa:
• Deja el brazo semiextendido: ni pegado al cuerpo ni bloqueado.
• Si el codo está muy cerrado, separa más la pelota del cuerpo con los pies.
• Ejercicio: golpes de fondo a pelota lanzada con un cono a un brazo de distancia como referencia.', 13),
  ('mejora-contact_height-defense', 'Cómo mejorar la altura del impacto (defensa)', 'improve', 'contact_height', 'defense', array['altura del impacto', 'defensa', 'mejorar']::text[], 'Qué es: la altura del impacto en el momento del impacto.

Por qué importa: Golpear a la altura correcta te deja controlar la dirección. Si impactas demasiado alto o demasiado bajo para ese golpe, normalmente es porque llegas tarde o no ajustas con las piernas.

Cómo mejorarlo en los golpes de defensa:
• En defensa la pelota suele ir baja: espera a que caiga y golpea entre cadera y pecho.
• En las paredes deja salir la pelota y que pierda altura antes de golpear.
• Ejercicio: salidas de pared dejando botar dos veces la pelota en tu mente antes de golpear (paciencia).', 14),
  ('mejora-contact_trunk_lean-defense', 'Cómo mejorar la inclinación del tronco (defensa)', 'improve', 'contact_trunk_lean', 'defense', array['inclinación del tronco', 'defensa', 'mejorar']::text[], 'Qué es: la inclinación del tronco en el momento del impacto.

Por qué importa: El tronco debe ser una base estable. Si se inclina de lado o hacia atrás en el impacto, la pala cambia de ángulo y la pelota se va.

Cómo mejorarlo en los golpes de defensa:
• Mantén el tronco erguido y estable; gira con los hombros, no te tumbes.
• Ejercicio: golpes de fondo con una pica sobre los hombros sin pala para sentir el giro sin inclinarte.', 15),
  ('mejora-contact_lateral-defense', 'Cómo mejorar la separación de la pelota (defensa)', 'improve', 'contact_lateral', 'defense', array['separación de la pelota', 'defensa', 'mejorar']::text[], 'Qué es: la separación de la pelota en el momento del impacto.

Por qué importa: La pelota debe estar al lado y por delante, a la distancia de tu brazo con la pala. Demasiado pegada te encoge; demasiado lejos te obliga a estirarte.

Cómo mejorarlo en los golpes de defensa:
• Colócate de perfil y deja la pelota al lado, a la distancia de tu brazo con la pala.
• En las paredes no te pegues al cristal: deja espacio para que la pelota salga.
• Ejercicio: salidas de pared con una marca en el suelo a 1,5 m del cristal que no puedes pisar.', 16),
  ('mejora-contact_knee_flexion-transition', 'Cómo mejorar la flexión de piernas (transición)', 'improve', 'contact_knee_flexion', 'transition', array['flexión de piernas', 'transición', 'mejorar']::text[], 'Qué es: la flexión de piernas en el momento del impacto.

Por qué importa: Las piernas son las que bajan el cuerpo a la pelota y las que generan la fuerza. Con poca flexión golpeas con la espalda y pierdes control; con demasiada, llegas tarde y te cuesta recuperar.

Cómo mejorarlo en los golpes de transición:
• En la transición las pelotas llegan bajas: flexiona más de lo que crees.
• Ejercicio: chiquitas y voleas bajas avanzando hacia la red, bajando con las piernas.
• En la bandeja, piernas algo flexionadas para controlar, no para saltar.', 17),
  ('mejora-contact_elbow_angle-transition', 'Cómo mejorar la ángulo del codo (transición)', 'improve', 'contact_elbow_angle', 'transition', array['ángulo del codo', 'transición', 'mejorar']::text[], 'Qué es: la ángulo del codo en el momento del impacto.

Por qué importa: El codo marca la distancia entre la pelota y el cuerpo. Muy cerrado: la pelota te come y golpeas encogido. Muy abierto o bloqueado: pierdes control y cargas el brazo.

Cómo mejorarlo en los golpes de transición:
• En la bandeja el codo no se bloquea: brazo casi estirado y relajado.
• En las voleas de transición, codo firme por delante.
• Ejercicio: bandejas a media altura con el codo a la altura del hombro en la preparación.', 18),
  ('mejora-contact_height-transition', 'Cómo mejorar la altura del impacto (transición)', 'improve', 'contact_height', 'transition', array['altura del impacto', 'transición', 'mejorar']::text[], 'Qué es: la altura del impacto en el momento del impacto.

Por qué importa: Golpear a la altura correcta te deja controlar la dirección. Si impactas demasiado alto o demasiado bajo para ese golpe, normalmente es porque llegas tarde o no ajustas con las piernas.

Cómo mejorarlo en los golpes de transición:
• Bandeja: impacto a la altura de la cabeza o algo por encima, nunca por detrás.
• Chiquita y volea de transición: baja a la pelota en vez de esperar a que suba.
• Ejercicio: bandejas a globos cortos con el impacto delante del hombro.', 19),
  ('mejora-contact_trunk_lean-transition', 'Cómo mejorar la inclinación del tronco (transición)', 'improve', 'contact_trunk_lean', 'transition', array['inclinación del tronco', 'transición', 'mejorar']::text[], 'Qué es: la inclinación del tronco en el momento del impacto.

Por qué importa: El tronco debe ser una base estable. Si se inclina de lado o hacia atrás en el impacto, la pala cambia de ángulo y la pelota se va.

Cómo mejorarlo en los golpes de transición:
• Tronco controlado: en la bandeja no te eches hacia atrás.
• Ejercicio: bandejas con el brazo libre apuntando a la pelota hasta el impacto.', 20),
  ('mejora-contact_lateral-transition', 'Cómo mejorar la separación de la pelota (transición)', 'improve', 'contact_lateral', 'transition', array['separación de la pelota', 'transición', 'mejorar']::text[], 'Qué es: la separación de la pelota en el momento del impacto.

Por qué importa: La pelota debe estar al lado y por delante, a la distancia de tu brazo con la pala. Demasiado pegada te encoge; demasiado lejos te obliga a estirarte.

Cómo mejorarlo en los golpes de transición:
• En el gancho la pelota va al lado de la cabeza, no encima.
• Ajusta con pasos laterales antes de golpear.
• Ejercicio: ganchos a pelota lanzada desde el lateral.', 21),
  ('giro-hombros', 'Girar los hombros a tiempo', 'technique', null, null, array['girar los hombros a tiempo']::text[], 'El giro de hombros es la preparación de los golpes de fondo. Si giras tarde, golpeas solo con el brazo y la pelota se queda corta o se va.

Cómo mejorarlo:
• Gira los hombros en cuanto sepas a qué lado va la pelota, antes del bote.
• En el revés, lleva la pala con la mano libre: te obliga a girar.
• Ejercicio: golpes de fondo diciendo «ya» en voz alta cuando terminas el giro; tiene que ser antes del bote.', 22),
  ('preparacion-corta', 'Preparación corta en la volea', 'technique', null, null, array['preparación corta en la volea']::text[], 'En la red no hay tiempo: una preparación larga te hace llegar tarde y perder control.

Cómo mejorarlo:
• La pala no pasa de la línea de los hombros; gira los hombros y bloquea.
• La cabeza de la pala siempre por encima de la muñeca.
• Ejercicio: voleas con la espalda cerca de una valla o pared: si la pala la toca, la preparación es demasiado larga.', 23),
  ('perfil-brazo-libre', 'Perfil y brazo libre en los golpes por arriba', 'technique', null, null, array['perfil y brazo libre en los golpes por arriba']::text[], 'Ponerte de perfil y señalar la pelota con el brazo libre te da equilibrio y te ayuda a medir la distancia.

Cómo mejorarlo:
• En cuanto veas el globo, gira y señala la pelota con la mano libre.
• Retrocede con pasos laterales, nunca de espaldas.
• Ejercicio: globos del entrenador; solo colocación y brazo señalando, sin golpear, 10 repeticiones.', 24),
  ('codo-alto', 'Codo alto en el remate', 'technique', null, null, array['codo alto en el remate']::text[], 'El codo alto en la preparación permite estirar el brazo en el impacto y golpear en el punto más alto.

Cómo mejorarlo:
• Codo a la altura del hombro o por encima, con la pala detrás de la espalda.
• Ejercicio: lanzamientos de pelota por encima de la cabeza (como un lanzador) para sentir el codo alto.', 25),
  ('terminacion-alta', 'Terminar arriba', 'technique', null, null, array['terminar arriba']::text[], 'En el globo y en los golpes liftados, terminar con la pala alta asegura que has golpeado de abajo arriba.

Cómo mejorarlo:
• Imagina que la pala tiene que acabar por encima de tu cabeza.
• Ejercicio: globos a una zona marcada al fondo, revisando la terminación en cada golpe.', 26),
  ('lectura-pared', 'Leer la pared', 'technique', null, null, array['leer la pared']::text[], 'En los golpes de pared, la clave es dejar distancia con el cristal y esperar a que la pelota salga y caiga.

Cómo mejorarlo:
• Colócate de perfil a un paso largo de la pared.
• Acompaña la pelota con pasos cortos, sin correr hacia ella.
• Ejercicio: el entrenador lanza a la pared y tú solo te colocas y dejas botar, sin golpear; después golpeas.', 27),
  ('pies-quietos', 'Pies quietos en el saque', 'technique', null, null, array['pies quietos en el saque']::text[], 'Un saque estable empieza con los pies quietos y el cuerpo de perfil: así repites siempre el mismo gesto.

Cómo mejorarlo:
• Coloca los pies antes de botar y no los muevas hasta el impacto.
• Ejercicio: 20 saques seguidos a la misma zona revisando que los pies no se mueven.', 28),
  ('chiquita-altura', 'La chiquita: suave y baja', 'technique', null, null, array['la chiquita: suave y baja']::text[], 'La chiquita busca los pies del rival: tiene que pasar baja por encima de la red y caer pronto.

Cómo mejorarlo:
• Golpe suave, cara de la pala algo abierta, poca terminación.
• Ejercicio: chiquitas a una zona marcada entre la red y la línea de saque.', 29);

-- 3) Preguntas ---------------------------------------------------------------------------------
create table public.vision_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  question text not null check (char_length(question) between 2 and 500),
  article_slugs text[] not null default '{}',
  answered boolean not null default false,
  created_at timestamptz not null default now()
);
create index vision_questions_user_idx on public.vision_questions (user_id, created_at desc);
alter table public.vision_questions enable row level security;
create policy "vision_questions: las suyas" on public.vision_questions for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_vision_staff()));
create policy "vision_questions: preguntar" on public.vision_questions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "vision_questions: borrar las suyas" on public.vision_questions for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.vision_questions to authenticated, service_role;

-- Límite: 60 preguntas por hora y usuario
create or replace function private.vision_questions_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.vision_questions
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.vision_questions_rate_limit() from public, anon, authenticated;
create trigger vision_questions_rate_limit before insert on public.vision_questions
  for each row execute function private.vision_questions_rate_limit();

-- 4) Global o borrador; 6) posición 3D -----------------------------------------------------------
alter table public.vision_videos add column in_global boolean not null default false;
update public.vision_videos set in_global = true; -- los análisis anteriores ya contaban
alter table public.vision_analyses add column pose3d jsonb check (pose3d is null or jsonb_typeof(pose3d) = 'array');

-- 5) Entrenadores --------------------------------------------------------------------------------
-- Puede ser entrenador: propietario, gestor o entrenador de un club/organización, o el equipo PLAYNEX.
-- (Cuando se activen los pagos, aquí se exigirá además la suscripción de entrenador/club.)
create or replace function private.can_coach(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.user_id = p_user_id and m.role in ('owner', 'manager', 'coach') and o.status = 'active'
  ) or exists (select 1 from public.platform_roles r where r.user_id = p_user_id);
$$;
revoke execute on function private.can_coach(uuid) from public, anon;
grant execute on function private.can_coach(uuid) to authenticated, service_role;

create table public.vision_coach_links (
  player_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  coach_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (player_id, coach_id),
  check (player_id <> coach_id)
);
alter table public.vision_coach_links enable row level security;
create policy "vision_coach_links: ver" on public.vision_coach_links for select to authenticated
  using (player_id = (select auth.uid()) or coach_id = (select auth.uid()) or (select private.is_vision_staff()));
create policy "vision_coach_links: el jugador quita" on public.vision_coach_links for delete to authenticated
  using (player_id = (select auth.uid()) or coach_id = (select auth.uid()));
grant select, delete on public.vision_coach_links to authenticated, service_role;

create or replace function private.is_linked_coach(p_player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.vision_coach_links
    where player_id = p_player_id and coach_id = (select auth.uid())
  ) and private.can_coach((select auth.uid()));
$$;
revoke execute on function private.is_linked_coach(uuid) from public, anon;
grant execute on function private.is_linked_coach(uuid) to authenticated, service_role;

-- El jugador vincula a su entrenador por email
create or replace function public.vision_add_coach(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coach uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_logged_in' using errcode = 'P0001'; end if;
  select id into v_coach from auth.users where lower(email) = lower(trim(p_email));
  if v_coach is null or v_coach = (select auth.uid()) then raise exception 'coach_not_found' using errcode = 'P0001'; end if;
  if not private.can_coach(v_coach) then raise exception 'not_a_coach' using errcode = 'P0001'; end if;
  insert into public.vision_coach_links (player_id, coach_id) values ((select auth.uid()), v_coach)
  on conflict do nothing;
  return v_coach;
end;
$$;
revoke execute on function public.vision_add_coach(text) from public, anon;
grant execute on function public.vision_add_coach(text) to authenticated;

-- Nombres para las listas (entrenadores del jugador y jugadores del entrenador)
create or replace function public.vision_my_coaching()
returns table (player_id uuid, coach_id uuid, player_name text, coach_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.player_id, l.coach_id,
    coalesce(pp.display_name, 'Jugador'), coalesce(pc.display_name, 'Entrenador'), l.created_at
  from public.vision_coach_links l
  left join public.profiles pp on pp.id = l.player_id
  left join public.profiles pc on pc.id = l.coach_id
  where l.player_id = (select auth.uid()) or l.coach_id = (select auth.uid())
  order by l.created_at desc;
$$;
revoke execute on function public.vision_my_coaching() from public, anon;
grant execute on function public.vision_my_coaching() to authenticated;

-- El entrenador vinculado puede ver la evaluación de su jugador
create policy "vision_videos: entrenador vinculado" on public.vision_videos for select to authenticated
  using ((select private.is_linked_coach(user_id)));
create policy "vision_evaluations: entrenador vinculado" on public.vision_evaluations for select to authenticated
  using ((select private.is_linked_coach(user_id)));

-- Metodología personalizada
create table public.vision_player_methodology (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references auth.users (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title text not null check (char_length(title) between 2 and 160),
  body text not null default '' check (char_length(body) <= 20000),
  file_path text check (file_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg|jpeg|webp|mp4|mov)$'),
  file_name text check (char_length(file_name) <= 200),
  created_at timestamptz not null default now()
);
create index vision_player_methodology_player_idx on public.vision_player_methodology (player_id, created_at desc);
alter table public.vision_player_methodology enable row level security;
create policy "vision_player_methodology: ver" on public.vision_player_methodology for select to authenticated
  using (player_id = (select auth.uid()) or author_id = (select auth.uid()) or (select private.is_vision_staff()));
create policy "vision_player_methodology: entrenador vinculado crea" on public.vision_player_methodology for insert to authenticated
  with check (author_id = (select auth.uid()) and ((select private.is_linked_coach(player_id)) or (select private.is_vision_staff())));
create policy "vision_player_methodology: autor borra" on public.vision_player_methodology for delete to authenticated
  using (author_id = (select auth.uid()) or (select private.is_vision_staff()));
grant select, insert, delete on public.vision_player_methodology to authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vision-methodology', 'vision-methodology', false, 52428800,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;

create policy "vision methodology: entrenador sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'vision-methodology' and (
    (select private.is_linked_coach(((storage.foldername(name))[1])::uuid)) or (select private.is_vision_staff())));
create policy "vision methodology: ver" on storage.objects for select to authenticated
  using (bucket_id = 'vision-methodology' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_linked_coach(((storage.foldername(name))[1])::uuid))
    or (select private.is_vision_staff())));
create policy "vision methodology: entrenador borra" on storage.objects for delete to authenticated
  using (bucket_id = 'vision-methodology' and (
    (select private.is_linked_coach(((storage.foldername(name))[1])::uuid)) or (select private.is_vision_staff())));

-- Ajustes (todo apagado hasta que el propietario lo apruebe)
insert into public.platform_settings (key, value) values
  ('vision_ai', '{"enabled": false}'),
  ('vision_coach_plan', '{"required": false}')
on conflict (key) do nothing;
