-- Buscador de jugadores de la cabecera.
begin;
select plan(3);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000e7001', 'busca@test.local', '{"username":"buscador_uno"}'),
  ('00000000-0000-0000-0000-0000000e7002', 'lola@test.local', '{"username":"lola_padel"}');

select ok(not has_function_privilege('anon', 'public.search_players(text)', 'EXECUTE'), 'un visitante no busca jugadores');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e7001","role":"authenticated"}', true);
select ok(exists (select 1 from public.search_players('lola_pa') where username = 'lola_padel'), 'encuentra por nombre de usuario');
select is((select count(*)::int from public.search_players('l')), 0, 'con una sola letra no busca');
reset role;

select * from finish();
rollback;
