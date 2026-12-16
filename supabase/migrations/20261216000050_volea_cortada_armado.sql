-- Nuestra metodología · volea cortada de ataque (derecha y revés), actualizada por el propietario
-- (16-12-2026). Se AÑADE y se actualiza; las guías personalizadas de entrenadores no se tocan.
--  - Armado moderado o AMPLIO: hay más tiempo para preparar y acelerar la pala. No se penaliza un
--    armado largo si hay buena coordinación corporal, anticipación y control del impacto.
--  - Objetivo táctico: que la pelota bote cerca de la línea de saque contraria y apenas llegue al
--    cristal de fondo (o con un rebote mínimo), dificultando el globo y manteniendo al rival a la defensa.
--  - Trayectoria de la pala: combina avance y descenso; una trayectoria más vertical NO es mejor.
--  - Se diferencia del bloqueo, cuyo armado es mucho más reducido.
--  - Solo con el cuerpo se valora la compatibilidad con el objetivo; bote, efecto y rebote no se
--    confirman sin analizar la pelota.

update public.vision_stroke_guides
set objective = 'Que la pelota bote cerca de la línea de saque contraria y apenas llegue al cristal de fondo o con un rebote mínimo, dificultando que el rival pueda hacer un buen globo y manteniéndolo en posición defensiva.',
    steps = steps || $j$[
      {"title": "Armado (actualizado): moderado o amplio",
       "detail": "En la volea cortada de ataque hay más tiempo para preparar y acelerar la pala, así que el armado puede ser moderado o amplio. Un armado largo NO es un error si hay buena coordinación del cuerpo, anticipación y control del impacto. Se valora la amplitud del armado según el tiempo disponible, la coordinación de la cadena cinética y la eficacia del golpe. Es muy distinto del bloqueo, cuyo armado es mucho más reducido.",
       "joints": "La pala combina avance y descenso hacia la bola: una trayectoria más vertical no hace mejor la volea cortada. Peso hacia delante y golpeo por delante del cuerpo."}
    ]$j$::jsonb,
    updated_at = now()
where stroke in ('volea_cortada_derecha', 'volea_cortada_reves')
  and not steps @> '[{"title": "Armado (actualizado): moderado o amplio"}]';

-- Perfil de la memoria biomecánica (si ya se ha importado)
update public.vision_stroke_profiles
set objective = 'Que la pelota bote cerca de la línea de saque contraria y apenas llegue al cristal de fondo o con un rebote mínimo, dificultando que el rival pueda hacer un buen globo y manteniéndolo en posición defensiva.',
    preparation = 'Split step y giro. Armado moderado o amplio: hay tiempo para preparar y acelerar la pala; un armado largo no es un error si hay buena coordinación, anticipación y control del impacto.',
    impact = 'Adelantado; la pala combina avance y descenso (una trayectoria más vertical no es mejor); cara moderadamente abierta.',
    mechanics = 'Rotacional controlada. Amplitud del armado valorada según el tiempo disponible, la coordinación de la cadena cinética y la eficacia del golpe. Distinta del bloqueo (armado mucho más reducido). Sin analizar la pelota no se confirman bote, efecto ni rebote.',
    knowledge_version = '0.1.1',
    updated_at = now()
where strokes && array['volea_cortada_derecha', 'volea_cortada_reves'];

-- Motor biomecánico (si hay configuración activa): armado esperado «moderado o amplio»
update public.vision_biomech_configs
set config = jsonb_set(
      jsonb_set(config, '{strokes,volea_cortada_derecha,backswing}', '"moderada o amplia"'),
      '{strokes,volea_cortada_reves,backswing}', '"moderada o amplia"')
where status = 'active'
  and config #> '{strokes,volea_cortada_derecha}' is not null
  and config #> '{strokes,volea_cortada_reves}' is not null;

insert into public.vision_knowledge (slug, title, category, stroke_category, tags, body, status, sort)
values (
  'volea-cortada-ataque-armado',
  'Volea cortada de ataque: armado moderado o amplio y objetivo táctico',
  'technique', 'attack',
  array['volea', 'volea cortada', 'armado', 'objetivo táctico', 'bloqueo']::text[],
  'En nuestra metodología, en la volea cortada de ataque (derecha y revés) el armado puede ser moderado o amplio, porque el jugador tiene más tiempo para preparar y acelerar la pala. Un armado largo no se penaliza si hay buena coordinación del cuerpo, anticipación y control del impacto: se valora la amplitud según el tiempo disponible, la coordinación de la cadena cinética y la eficacia del golpe.

Objetivo táctico: que la pelota bote cerca de la línea de saque contraria y apenas llegue al cristal de fondo, o con un rebote mínimo, para que el rival no pueda hacer un buen globo y siga defendiendo.

La trayectoria de la pala combina avance y descenso: una trayectoria más vertical no hace mejor la volea cortada.

Es muy distinta de la volea de bloqueo, cuyo armado es mucho más reducido.

Si solo se analiza el cuerpo, se valora si el gesto es compatible con ese objetivo, pero el bote, el efecto y el rebote no se pueden confirmar sin analizar la pelota.',
  'validated', 43
)
on conflict (slug) do nothing;
