-- La metodología base sigue la «Guía de objetivos tácticos».
begin;
select plan(7);

select is((select count(*)::int from public.vision_stroke_guides where active), 36, '36 golpes activos, los de la guía');
select is((select name from public.vision_stroke_guides where stroke = 'saque'), 'Saque de primer servicio', 'el saque toma el nombre de la guía');
select ok((select objective from public.vision_stroke_guides where stroke = 'globo_alto_reves') like '%3–4 m del cristal de fondo%', 'el globo alto lleva el objetivo de la guía');
select is((select name from public.vision_stroke_guides where stroke = 'rulo'), 'Rulo liftado a la reja', 'rulo liftado a la reja');
select ok(not (select active from public.vision_stroke_guides where stroke = 'bajada_pared_derecha'), 'la bajada de pared no está en la guía');
select is((select stroke from public.vision_stroke_guides where active order by sort limit 1), 'saque', 'el orden empieza por el saque, como la guía');
select ok((select steps::text from public.vision_stroke_guides where stroke = 'gancho') like '%golpe plano%', 'el gancho se explica como golpe plano');

select * from finish();
rollback;
