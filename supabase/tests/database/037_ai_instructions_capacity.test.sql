-- Instrucciones permanentes: 20.000 y 50.000 caracteres se guardan y se recuperan EXACTOS;
-- por encima de 60.000 se rechaza (no se recorta). Todo dentro de una transacción que se deshace.
begin;
select plan(6);

-- Texto de prueba con acentos, ñ, emojis y saltos de línea
create temporary table t_txt as
select repeat('PROMPT MAESTRO GNOHUB · apartado ñ áé 🎾' || chr(10), 1000) as base;

update public.ai_settings set value = to_jsonb(left((select repeat(base, 1) from t_txt), 20000)) where key = 'vision_instructions';
select is(char_length((select value #>> '{}' from public.ai_settings where key = 'vision_instructions')), 20000, 'se guardan 20.000 caracteres');
select is((select value #>> '{}' from public.ai_settings where key = 'vision_instructions'), (select left(base, 20000) from t_txt), 'y se recuperan exactos');

update public.ai_settings set value = to_jsonb((select left(repeat(base, 2), 50000) from t_txt)) where key = 'vision_instructions';
select is(char_length((select value #>> '{}' from public.ai_settings where key = 'vision_instructions')), 50000, 'se guardan 50.000 caracteres');
select is(md5((select value #>> '{}' from public.ai_settings where key = 'vision_instructions')), (select md5(left(repeat(base, 2), 50000)) from t_txt), 'y se recuperan exactos (misma huella)');

select throws_ok(
  $$ update public.ai_settings set value = to_jsonb(repeat('x', 60001)) where key = 'vision_instructions' $$,
  '23514', null, 'por encima de 60.000 se rechaza: nunca se recorta'
);
select ok(char_length((select public.vision_ai_memory('volea_cortada_derecha')) ->> 'vision_instructions') = 50000, 'la memoria del análisis entrega las instrucciones completas');

select * from finish();
rollback;
