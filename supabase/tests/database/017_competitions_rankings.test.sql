-- Competiciones (formato después, precios por jugador) y ranking por ámbito.
begin;
select plan(6);

select has_column('public', 'tournaments', 'kind', 'cada competición es torneo o liga');
select col_is_null('public', 'tournament_categories', 'format', 'el formato se elige al hacer el cuadro');
select col_is_null('public', 'tournament_categories', 'max_teams', 'el máximo de parejas es opcional');
select has_column('public', 'tournament_categories', 'second_entry_fee_cents', 'precio de la segunda inscripción');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b4001', 'rank-a@test.local'),
  ('00000000-0000-0000-0000-0000000b4002', 'rank-b@test.local');
update public.profiles set city = 'Guadix', province = 'Granada', region = 'Andalucía', country_code = 'ES' where id = '00000000-0000-0000-0000-0000000b4001';
update public.profiles set city = 'GUADIX ', province = 'Granada', region = 'Andalucia', country_code = 'ES' where id = '00000000-0000-0000-0000-0000000b4002';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b4001","role":"authenticated"}', true);
select is((public.get_area_ranking('points', 'local') ->> 'has_place')::boolean, true, 'con localidad en el perfil hay ranking local');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b4002","role":"authenticated"}', true);
update public.profiles set city = null where id = '00000000-0000-0000-0000-0000000b4002';
select is((public.get_area_ranking('points', 'local') ->> 'has_place')::boolean, false, 'sin localidad, el ranking local pide completarla');

select * from finish();
rollback;
