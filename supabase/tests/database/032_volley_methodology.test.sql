-- Nuestra metodología de voleas: estándar, cortada de ataque y bloqueo.
begin;
select plan(3);

select ok(
  (select bool_and(steps @> '[{"title": "Armado y peso (volea cortada de ataque)"}]') from public.vision_stroke_guides where stroke in ('volea_cortada_derecha', 'volea_cortada_reves')),
  'las voleas cortadas de ataque explican el armado y el peso muy hacia delante'
);
select ok(
  (select bool_and(steps @> '[{"title": "Claves de la volea de bloqueo"}]') from public.vision_stroke_guides where stroke in ('volea_bloqueo_derecha', 'volea_bloqueo_reves')),
  'las voleas de bloqueo explican: sin paso, brazo recto y codos cerca'
);
select is(
  (select count(*)::int from public.vision_knowledge where slug in ('volea-estandar', 'volea-bloqueo') and status = 'validated'),
  2,
  'la memoria incluye la volea estándar y la de bloqueo'
);

select * from finish();
rollback;
