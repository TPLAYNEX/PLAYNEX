-- Historial de instrucciones: cada cambio guarda la versión anterior; solo el equipo lo ve.
begin;
select plan(3);

update public.ai_settings set value = to_jsonb('versión A'::text) where key = 'vision_instructions';
update public.ai_settings set value = to_jsonb('versión B'::text) where key = 'vision_instructions';
select is((select value #>> '{}' from public.ai_settings_history where key = 'vision_instructions' order by id desc limit 1), 'versión A', 'al cambiar se guarda la versión anterior');
update public.ai_settings set value = to_jsonb('versión B'::text) where key = 'vision_instructions';
select is((select count(*)::int from public.ai_settings_history where key = 'vision_instructions' and value #>> '{}' = 'versión B'), 0, 'si no cambia, no se duplica');

insert into auth.users (id, email) values ('e0000000-0000-0000-0000-000000000001', 'hist@test.playnex');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from public.ai_settings_history), 0, 'un jugador no ve el historial');

select * from finish();
rollback;
