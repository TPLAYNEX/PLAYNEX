-- PuntoLab Vision · nuestra metodología de voleas (dictada por el propietario, 16-12-2026).
-- Se AÑADE a lo que hay (no se sustituye nada); las guías personalizadas de entrenadores no se tocan.
--  - Volea estándar: armado corto; la bola bota cerca de la línea y apenas llega a la pared (o con
--    poco rebote); se golpea entre hombros y cadera; peso hacia delante con el apoyo y el paso.
--  - Volea cortada de ataque: se puede armar un poco más que en la estándar (hay tiempo) y el cuerpo
--    se transfiere muy hacia delante para atacar la bola.
--  - Volea de bloqueo: sin paso adelante; giro de hombros; brazo recto (no arriba y luego abajo);
--    codos cerca del cuerpo para más estabilidad; tiro medianamente plano y cortado.
-- Apoyos: derecha → diestro apoya primero la izquierda y da el paso con la derecha (zurdo al
-- contrario); revés → los mismos conceptos, al revés que en la derecha.

update public.vision_stroke_guides
set steps = steps || $j$[
  {"title": "Armado y peso (volea cortada de ataque)",
   "detail": "Como en la cortada de ataque hay tiempo, se puede armar un poco más que en la volea estándar (que tiene un armado corto). El cuerpo se transfiere MUY hacia delante con el objetivo de atacar la bola. La bola se golpea entre los hombros y la cadera.",
   "joints": "Derecha: si eres diestro, apoya primero la izquierda y da el paso con la derecha; si eres zurdo, al contrario. Peso claramente hacia delante al golpear."}
]$j$::jsonb, updated_at = now()
where stroke = 'volea_cortada_derecha' and not steps @> '[{"title": "Armado y peso (volea cortada de ataque)"}]';

update public.vision_stroke_guides
set steps = steps || $j$[
  {"title": "Armado y peso (volea cortada de ataque)",
   "detail": "Como en la cortada de ataque hay tiempo, se puede armar un poco más que en la volea estándar (que tiene un armado corto). El cuerpo se transfiere MUY hacia delante con el objetivo de atacar la bola. La bola se golpea entre los hombros y la cadera.",
   "joints": "Revés: los mismos apoyos que en la derecha, pero al contrario (si eres diestro, apoya primero la derecha y da el paso con la izquierda; si eres zurdo, al contrario). Peso claramente hacia delante al golpear."}
]$j$::jsonb, updated_at = now()
where stroke = 'volea_cortada_reves' and not steps @> '[{"title": "Armado y peso (volea cortada de ataque)"}]';

update public.vision_stroke_guides
set steps = steps || $j$[
  {"title": "Claves de la volea de bloqueo",
   "detail": "En la volea de bloqueo NO se da el paso hacia delante. Se giran los hombros y el movimiento del brazo es RECTO (no arriba y después abajo como en las voleas cortadas). No hay tiempo de reacción: los codos van cerca del cuerpo para tener más estabilidad. El tiro sale medianamente plano y cortado.",
   "joints": "Sin paso adelante; giro de hombros; codos pegados al cuerpo; brazo y pala en línea recta hacia la bola, con recorrido corto."}
]$j$::jsonb, updated_at = now()
where stroke in ('volea_bloqueo_derecha', 'volea_bloqueo_reves') and not steps @> '[{"title": "Claves de la volea de bloqueo"}]';

insert into public.vision_knowledge (slug, title, category, metric, stroke_category, tags, body, status, sort)
values
(
  'volea-estandar',
  'Volea estándar de derecha y de revés',
  'technique', null, 'attack',
  array['volea', 'volea estándar', 'armado', 'apoyos', 'paso', 'derecha', 'revés']::text[],
  'En nuestra metodología, la volea estándar tiene un armado corto. El objetivo es que la bola bote cerca de la línea y apenas llegue a la pared o, si llega, con poco rebote.

Claves:
1. La bola se golpea entre los hombros y la cadera.
2. El peso del cuerpo va hacia delante.
3. Apoyos en la volea de derecha: si eres diestro, apoya primero la izquierda y da el paso con la derecha; si eres zurdo, al contrario.
4. En la volea de revés se aplican los mismos conceptos (armado corto, bola entre hombros y cadera, peso hacia delante), con los apoyos al contrario que en la derecha.

Diferencia con la volea cortada de ataque: en la cortada de ataque hay tiempo, así que se puede armar un poco más, y el cuerpo se transfiere muy hacia delante para atacar la bola.',
  'validated', 41
),
(
  'volea-bloqueo',
  'Volea de bloqueo: sin paso, brazo recto y codos cerca del cuerpo',
  'technique', null, 'defense',
  array['volea', 'bloqueo', 'volea de bloqueo', 'reacción', 'codos', 'estabilidad']::text[],
  'En nuestra metodología, en la volea de bloqueo no se da el paso hacia delante.

Claves:
1. Los hombros se giran.
2. El movimiento del brazo es recto, no arriba y después abajo como en las voleas cortadas.
3. En este tiro no hay tiempo de reacción, por eso los codos van cerca del cuerpo, para tener más estabilidad.
4. El tiro debe salir medianamente plano y cortado.',
  'validated', 42
)
on conflict (slug) do nothing;
