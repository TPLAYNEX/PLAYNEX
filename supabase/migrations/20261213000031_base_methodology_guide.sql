-- PLAYNEX Vision · metodología base = «Guía de objetivos tácticos» del propietario (dic 2026).
-- 1) Cada golpe toma el nombre y el objetivo táctico de la guía (sustituye a los anteriores).
-- 2) Orden de la guía: saque → fondo y defensa → globos y chiquita → voleas → dejada →
--    golpes aéreos → remates.
-- 3) Los golpes que no aparecen en la guía quedan inactivos (no se borran: los análisis antiguos
--    los conservan y el equipo técnico puede reactivarlos en Administración → Vision):
--    pared lateral, bajada de pared y chiquita con pared.
-- Las metodologías personalizadas de los entrenadores no se tocan.

with guide (stroke, name, sort, objective) as (values
  -- Saque
  ('saque', 'Saque de primer servicio', 1,
   'Priorizar un primer saque que dificulte el resto ofensivo. Buscar una colocación y un rebote que limiten el globo de calidad y el contraataque, facilitando la subida a la red.'),
  -- Golpes de fondo y defensa
  ('derecha_plana', 'Derecha plana de fondo, sin pared', 2,
   'Disimular la intención con un armado similar al del globo y resolver con un golpe plano. Buscar una trayectoria que limite las opciones de ataque del voleador.'),
  ('reves_plano', 'Revés plano de fondo, sin pared', 3,
   'Disimular la intención con un armado similar al del globo y resolver con un golpe plano. Buscar una trayectoria que limite las opciones de ataque del voleador.'),
  ('derecha_liftada', 'Derecha liftada de fondo, sin pared', 4,
   'Aprovechar la caída de la pelota para que el rival tenga que volear por debajo de la altura de la red. Si supera al voleador, buscar que se quede antes del cristal de fondo contrario.'),
  ('reves_liftado', 'Revés liftado de fondo, sin pared', 5,
   'Aprovechar la caída de la pelota para que el rival tenga que volear por debajo de la altura de la red. Si supera al voleador, buscar que se quede antes del cristal de fondo contrario.'),
  ('salida_pared_derecha', 'Salida de pared de derecha', 6,
   'Aprovechar el rebote del cristal para jugar una pelota que limite el ataque rival. Mantener una preparación compatible con el globo para ocultar hasta el último momento si se jugará por abajo o por arriba.'),
  ('salida_pared_reves', 'Salida de pared de revés', 7,
   'Aprovechar el rebote del cristal para jugar una pelota que limite el ataque rival. Mantener una preparación compatible con el globo para ocultar hasta el último momento si se jugará por abajo o por arriba.'),
  ('doble_pared_abierta_derecha', 'Defensa de doble pared abierta de derecha', 8,
   'Resolver una pelota exigente tras el rebote en dos paredes. Ajustar la colocación y el momento de impacto para recuperar el control con la mayor calidad de tiro que permita la situación.'),
  ('doble_pared_abierta_reves', 'Defensa de doble pared abierta de revés', 9,
   'Resolver una pelota exigente tras el rebote en dos paredes. Ajustar la colocación y el momento de impacto para recuperar el control con la mayor calidad de tiro que permita la situación.'),
  ('doble_pared_cerrada_derecha', 'Defensa de doble pared cerrada de derecha', 10,
   'Resolver una pelota exigente tras el rebote en dos paredes. Ajustar la colocación y el momento de impacto para recuperar el control con la mayor calidad de tiro que permita la situación.'),
  ('doble_pared_cerrada_reves', 'Defensa de doble pared cerrada de revés', 11,
   'Resolver una pelota exigente tras el rebote en dos paredes. Ajustar la colocación y el momento de impacto para recuperar el control con la mayor calidad de tiro que permita la situación.'),
  -- Globos y chiquita
  ('globo_alto_derecha', 'Globo alto de derecha', 12,
   'Combinar altura y profundidad para forzar al rival a retroceder y dificultar un golpe aéreo cómodo. Buscar una caída próxima a la vertical, con un bote orientativo a 3–4 m del cristal de fondo contrario.'),
  ('globo_alto_reves', 'Globo alto de revés', 13,
   'Combinar altura y profundidad para forzar al rival a retroceder y dificultar un golpe aéreo cómodo. Buscar una caída próxima a la vertical, con un bote orientativo a 3–4 m del cristal de fondo contrario.'),
  ('globo_rapido_derecha', 'Globo rápido de derecha', 14,
   'Reducir el tiempo de reacción y armado del rival. Amagar un golpe por abajo y enviar la pelota con una trayectoria tensa y profunda, con altura suficiente para superar al jugador de red.'),
  ('globo_rapido_reves', 'Globo rápido de revés', 15,
   'Reducir el tiempo de reacción y armado del rival. Amagar un golpe por abajo y enviar la pelota con una trayectoria tensa y profunda, con altura suficiente para superar al jugador de red.'),
  ('chiquita_derecha', 'Chiquita de derecha', 16,
   'En una pelota cómoda, simular la preparación del globo y jugar una bola corta que llegue al voleador por debajo de la altura de la red. Forzar un contacto bajo para neutralizar su ataque o abrir una oportunidad de contraataque.'),
  ('chiquita_reves', 'Chiquita de revés', 17,
   'En una pelota cómoda, simular la preparación del globo y jugar una bola corta que llegue al voleador por debajo de la altura de la red. Forzar un contacto bajo para neutralizar su ataque o abrir una oportunidad de contraataque.'),
  -- Voleas de derecha y de revés
  ('volea_cortada_derecha', 'Volea cortada de ataque de derecha', 18,
   'Mantener al rival en defensa con un efecto cortado que produzca un bote bajo y deje la pelota cerca del cristal de fondo, con un rebote mínimo si llega a tocarlo. Obligar al defensor a jugar desde una posición baja y dificultar que levante un globo de calidad.'),
  ('volea_cortada_reves', 'Volea cortada de ataque de revés', 19,
   'Mantener al rival en defensa con un efecto cortado que produzca un bote bajo y deje la pelota cerca del cristal de fondo, con un rebote mínimo si llega a tocarlo. Obligar al defensor a jugar desde una posición baja y dificultar que levante un globo de calidad.'),
  ('volea_plana_derecha', 'Volea plana de ataque o chancletazo de derecha', 20,
   'Aprovechar una pelota cómoda para cambiar el ritmo. Impactar en plano y proyectar la pelota hacia delante con una trayectoria recta y rápida, reduciendo el tiempo de reacción del defensor.'),
  ('volea_plana_reves', 'Volea plana de ataque o chancletazo de revés', 21,
   'Aprovechar una pelota cómoda para cambiar el ritmo. Impactar en plano y proyectar la pelota hacia delante con una trayectoria recta y rápida, reduciendo el tiempo de reacción del defensor.'),
  ('volea_bloqueo_derecha', 'Volea de bloqueo de derecha', 22,
   'Interceptar el golpe ofensivo con un gesto compacto y redirigir la pelota hacia el espacio libre. Ante una víbora u otro golpe aéreo, buscar el espacio corto, los laterales o el centro, según la posición rival, procurando que la pelota quede sin rebote de fondo.'),
  ('volea_bloqueo_reves', 'Volea de bloqueo de revés', 23,
   'Interceptar el golpe ofensivo con un gesto compacto y redirigir la pelota hacia el espacio libre. Ante una víbora u otro golpe aéreo, buscar el espacio corto, los laterales o el centro, según la posición rival, procurando que la pelota quede sin rebote de fondo.'),
  ('volea_transicion_derecha', 'Volea de transición de derecha', 24,
   'Interceptar la pelota durante el avance hacia la red y dirigirla hacia un hueco o a los pies del rival. Ajustar el contacto entre plano y ligeramente cortado según la altura de impacto. Priorizar un tiro seguro que permita ganar la red, generar una pelota de definición o cerrar el punto.'),
  ('volea_transicion_reves', 'Volea de transición de revés', 25,
   'Interceptar la pelota durante el avance hacia la red y dirigirla hacia un hueco o a los pies del rival. Ajustar el contacto entre plano y ligeramente cortado según la altura de impacto. Priorizar un tiro seguro que permita ganar la red, generar una pelota de definición o cerrar el punto.'),
  ('volea_reja_derecha', 'Volea a la reja de derecha', 26,
   'Jugar en cruzado hacia la reja lateral, con un bote orientativo a 1 m del lateral. Desplazar al defensor y aprovechar la variabilidad del rebote en la reja para dificultar la devolución.'),
  ('volea_reja_reves', 'Volea a la reja de revés', 27,
   'Jugar en cruzado hacia la reja lateral, con un bote orientativo a 1 m del lateral. Desplazar al defensor y aprovechar la variabilidad del rebote en la reja para dificultar la devolución.'),
  -- Dejada
  ('dejada', 'Dejada', 28,
   'Ocultar la intención hasta el impacto y amortiguar la pelota para que el primer bote quede cerca de la red y el segundo se produzca lo antes posible. Reducir el tiempo disponible para que el rival llegue a levantarla.'),
  -- Golpes aéreos de control, ataque y variación
  ('bandeja', 'Bandeja', 29,
   'Ganar tiempo para recuperar la red con un margen de seguridad alto. Buscar una trayectoria de doble pared o sin rebote de fondo, según el ángulo disponible. Limitar la posibilidad de que el rival juegue a los pies del golpeador durante la recuperación.'),
  ('vibora', 'Víbora', 30,
   'Generar dificultad en el fondo mediante efecto y, cuando la pelota lo permita, velocidad. Buscar un error directo o una devolución débil que facilite la definición con la siguiente volea. Si el rival anticipa el contraataque, variar la dirección o dirigir la pelota a sus pies.'),
  ('gancho', 'Gancho', 31,
   'Ejecutar un golpe plano. Si un defensor avanza a media pista para contraatacar, buscar sus pies. Si permanece en el fondo, jugar cruzado hacia la unión entre la reja y el cristal lateral, procurando que la pelota se quede antes del cristal de fondo.'),
  ('rulo', 'Rulo liftado a la reja', 32,
   'Amagar el remate por tres para provocar que el defensor se adelante y, si lo hace, jugarle a los pies. Si espera cerca de la reja, buscar un bote próximo a ella y un liftado marcado para dificultar el contragolpe. Si se juega al centro, procurar que la pelota no alcance el cristal de fondo.'),
  -- Remates de definición
  ('remate_liftado', 'Remate liftado desde distancia', 33,
   'Desde unos 15 m del cristal de fondo contrario, imprimir liftado para que la pelota gane la máxima altura posible tras rebotar en el cristal. Buscar una trayectoria fuera del alcance del defensor.'),
  ('remate_plano', 'Remate plano de retorno', 34,
   'Desde 10–15 m del cristal de fondo contrario, golpear en plano para que, tras el rebote, la pelota regrese con la mayor velocidad y altura posibles. Reducir el tiempo de reacción del defensor y dificultar que alcance la devolución.'),
  ('remate_por_tres', 'Remate por tres', 35,
   'Tras el rebote en el cristal de fondo, buscar que la pelota salga por encima del cerramiento lateral de 3 m, lo más lateral y alejada de la puerta posible. Ajustar el efecto entre liftado y plano según la distancia al cristal y el ángulo de salida.'),
  ('remate_por_cuatro', 'Remate por cuatro', 36,
   'Desde unos 0–5 m de la red, ejecutar un remate plano y contundente. Buscar que, después del bote, la pelota supere directamente el cerramiento de fondo de 4 m con la mayor velocidad posible.')
)
update public.vision_stroke_guides g
set name = guide.name, sort = guide.sort, objective = guide.objective, active = true
from guide, public.sports s
where s.code = 'padel' and g.sport_id = s.id and g.stroke = guide.stroke;

-- Golpes que no están en la guía: inactivos
update public.vision_stroke_guides g
set active = false
from public.sports s
where s.code = 'padel' and g.sport_id = s.id
  and g.stroke in ('pared_lateral_derecha', 'pared_lateral_reves', 'bajada_pared_derecha', 'bajada_pared_reves',
                   'chiquita_pared_derecha', 'chiquita_pared_reves');

-- El gancho de la guía es un golpe plano (antes decía «cortando»): se corrige su paso de impacto
-- si el equipo técnico no lo ha editado
update public.vision_stroke_guides g
set steps = (
  select jsonb_agg(
    case when st ->> 'title' = 'Impacto'
      then jsonb_set(st, '{detail}', to_jsonb('Golpea al lado de la cabeza con un movimiento envolvente y la pala plana: golpe plano, sin cortar la pelota.'::text))
      else st end order by ord)
  from jsonb_array_elements(g.steps) with ordinality as e(st, ord))
where g.stroke = 'gancho' and g.updated_by is null;
