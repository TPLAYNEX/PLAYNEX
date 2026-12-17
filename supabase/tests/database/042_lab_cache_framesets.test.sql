-- Caché (escrituras registradas) y fotogramas del laboratorio: solo el equipo.
begin;
select plan(5);

select has_column('public', 'ai_calls', 'cache_write_tokens', 'ai_calls registra las escrituras de caché');
select has_column('public', 'vision_lab_runs', 'review', 'las pruebas admiten la valoración manual del equipo');
select ok((select relrowsecurity from pg_class where oid = 'public.vision_lab_framesets'::regclass), 'los fotogramas del laboratorio tienen RLS');

insert into auth.users (id, email) values ('f0000000-0000-0000-0000-000000000002', 'lab2@test.playnex');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.vision_lab_framesets), 0, 'un jugador no ve los fotogramas del laboratorio');
select throws_ok(
  $$ insert into public.vision_lab_framesets (analysis_id, sha256, settings, images) values (gen_random_uuid(), repeat('a', 64), '{}', '[]') $$,
  '42501', null, 'ni puede guardarlos');

select * from finish();
rollback;
