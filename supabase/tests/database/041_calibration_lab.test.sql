-- Laboratorio: solo el equipo; PROMPT MAESTRO V2 con el principio y sin «No regales puntuaciones».
begin;
select plan(6);

select ok((select value #>> '{}' from public.ai_settings where key = 'vision_instructions_v2') like 'PRINCIPIO PRIORITARIO DE PUNTUACIÓN%', 'la V2 empieza con el principio del propietario');
select ok((select value #>> '{}' from public.ai_settings where key = 'vision_instructions_v2') !~* 'no regales', 'la V2 no contiene «No regales puntuaciones»');
select ok((select (value->>'chars')::int from public.ai_settings where key = 'vision_instructions_v2_meta') = char_length((select value #>> '{}' from public.ai_settings where key = 'vision_instructions_v2')), 'la V2 tiene su versión y su huella');
select ok((select public.vision_ai_memory('x')) ? 'vision_instructions_v2', 'la memoria del análisis entrega la versión V2');

insert into auth.users (id, email) values ('f0000000-0000-0000-0000-000000000001', 'lab@test.playnex');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_lab_runs), 0, 'un jugador no ve el laboratorio');
select throws_ok($$ insert into public.vision_lab_references (analysis_id, coach_name, scores) values (gen_random_uuid(), 'x', '{}') $$, '42501', null, 'ni puede guardar referencias');

select * from finish();
rollback;
