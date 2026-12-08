-- Permisos de la API: escrituras normales permitidas (RLS decide) y restricciones deliberadas intactas.
begin;
select plan(8);

select ok(has_table_privilege('authenticated', 'public.profiles', 'UPDATE'), 'authenticated puede actualizar profiles (RLS filtra)');
select ok(has_table_privilege('authenticated', 'public.vision_profiles', 'INSERT'), 'authenticated puede insertar vision_profiles');
select ok(has_table_privilege('anon', 'public.sports', 'SELECT'), 'anon puede leer sports');
select ok(not has_table_privilege('authenticated', 'public.payments', 'INSERT'), 'payments sigue cerrado a escrituras');
select ok(not has_table_privilege('authenticated', 'public.matches', 'UPDATE'), 'matches solo vía RPC');
select ok(has_function_privilege('authenticated', 'private.is_suspended(uuid)', 'EXECUTE'), 'helper de RLS ejecutable');
select ok(not has_function_privilege('authenticated', 'public.record_payment_event(text, text, public.payment_status, integer)', 'EXECUTE'), 'record_payment_event solo service_role');
select ok(not has_function_privilege('anon', 'public.create_booking(uuid, timestamptz, integer)', 'EXECUTE'), 'anon no puede reservar');

select * from finish();
rollback;
