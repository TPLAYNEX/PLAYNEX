-- Disponibilidad por pista: tabla con RLS y comprobación en cada reserva.
begin;
select plan(4);
select has_table('public', 'court_availability', 'existe la disponibilidad por pista');
select ok((select relrowsecurity from pg_class where oid = 'public.court_availability'::regclass), 'tiene RLS');
select has_trigger('public', 'bookings', 'bookings_check_court_availability', 'cada reserva comprueba las franjas de la pista');
select ok(not has_table_privilege('anon', 'public.court_availability', 'INSERT'), 'solo el club publica franjas');
select * from finish();
rollback;
