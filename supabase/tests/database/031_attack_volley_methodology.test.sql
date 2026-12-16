-- Nuestra metodología: diferencia entre la volea cortada y la volea plana de ataque.
begin;
select plan(3);

select ok(
  (select bool_and(steps @> '[{"title": "Diferencia con la volea plana (chancletazo)"}]') from public.vision_stroke_guides where stroke in ('volea_cortada_derecha', 'volea_cortada_reves')),
  'las voleas cortadas explican que se entra de arriba abajo y terminan menos'
);
select ok(
  (select bool_and(steps @> '[{"title": "Diferencia con la volea cortada"}]') from public.vision_stroke_guides where stroke in ('volea_plana_derecha', 'volea_plana_reves')),
  'las voleas planas explican el movimiento recto y la mayor terminación'
);
select is(
  (select status from public.vision_knowledge where slug = 'volea-cortada-vs-plana-ataque'),
  'validated',
  'la memoria de la metodología incluye la diferencia entre las dos voleas'
);

select * from finish();
rollback;
