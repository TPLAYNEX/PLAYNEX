-- PuntoLab Vision · nuestra metodología: volea cortada de ataque frente a volea plana de ataque
-- (chancletazo), según el propietario (dic 2026). Se AÑADE a lo que ya hay (no se sustituye nada):
--  - la mecánica de las dos es similar;
--  - lo que las diferencia es la trayectoria de la pala: en la cortada se entra de arriba hacia
--    abajo; en la plana el movimiento es recto para que la pelota salga plana;
--  - la terminación de la cortada es menos pronunciada; en la plana el peso se transfiere más hacia
--    delante y por eso la terminación es mayor.
-- Las guías personalizadas de los entrenadores no se tocan.

update public.vision_stroke_guides
set steps = steps || $j$[
  {"title": "Diferencia con la volea plana (chancletazo)",
   "detail": "La mecánica es similar a la de la volea plana de ataque. Lo que cambia es la trayectoria de la pala: en la cortada se entra de ARRIBA HACIA ABAJO. La terminación es MENOS pronunciada que en la plana: la pala acaba por delante, corta, y vuelves enseguida a la posición de volea.",
   "joints": "Mismo trabajo de piernas, cadera y tronco que en la volea plana; el hombro y el antebrazo guían la pala de arriba abajo con la cara abierta, sin acompañar tanto el peso hacia delante."}
]$j$::jsonb,
    updated_at = now()
where stroke in ('volea_cortada_derecha', 'volea_cortada_reves')
  and not steps @> '[{"title": "Diferencia con la volea plana (chancletazo)"}]';

update public.vision_stroke_guides
set steps = steps || $j$[
  {"title": "Diferencia con la volea cortada",
   "detail": "La mecánica es similar a la de la volea cortada de ataque. Lo que cambia es la trayectoria de la pala: aquí el movimiento es RECTO para que la pelota salga plana. Como el peso se transfiere más hacia delante, la terminación es MAYOR que en la volea cortada.",
   "joints": "Mismo trabajo de piernas, cadera y tronco que en la volea cortada, pero con más transferencia del peso hacia delante (pierna delantera) y un acompañamiento más largo del brazo y la pala."}
]$j$::jsonb,
    updated_at = now()
where stroke in ('volea_plana_derecha', 'volea_plana_reves')
  and not steps @> '[{"title": "Diferencia con la volea cortada"}]';

insert into public.vision_knowledge (slug, title, category, metric, stroke_category, tags, body, status, sort)
values (
  'volea-cortada-vs-plana-ataque',
  'Volea cortada de ataque y volea plana de ataque (chancletazo): en qué se diferencian',
  'technique', null, 'attack',
  array['volea', 'volea cortada', 'volea plana', 'chancletazo', 'ataque', 'terminación', 'trayectoria']::text[],
  'En nuestra metodología, la volea cortada de ataque y la volea plana de ataque (chancletazo) tienen una mecánica similar: misma posición, mismo split-step, preparación corta y paso hacia la pelota para golpear por delante.

Lo que cambia de una a otra:
1. Trayectoria de la pala. En la volea cortada se entra de arriba hacia abajo (cara de la pala abierta), para dar efecto cortado. En la volea plana el movimiento es recto, para que la pelota salga plana y rápida.
2. Terminación. En la volea cortada la terminación es menos pronunciada. En la volea plana el peso se transfiere más hacia delante y, por eso, la terminación es mayor.

Al revisar un golpe: si una volea cortada termina con un acompañamiento largo, como el de la plana, la terminación es excesiva; si una volea plana se queda corta, sin pasar el peso hacia delante, le falta terminación.',
  'validated', 40
)
on conflict (slug) do nothing;
