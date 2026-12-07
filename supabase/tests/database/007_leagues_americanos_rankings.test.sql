-- Pruebas de la fase 8: americanos, ligas, rankings y estadísticas del club.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a8000000-0000-0000-0000-000000000001', 'org@test.playnex', '{"display_name":"Organizadora"}'),
  ('a8000000-0000-0000-0000-000000000002', 'jug@test.playnex', '{"display_name":"Jugador"}'),
  ('a8000000-0000-0000-0000-000000000003', 'top@test.playnex', '{"display_name":"Top"}');

-- 1: la liga es un formato más de torneo
select ok('league' = any (enum_range(null::public.tournament_format)::text[]), 'Existe el formato liga');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into public.americanos (id, sport_id, name, starts_at, location_name, max_players)
select 'a8100000-0000-0000-0000-000000000001', id, 'Americano del viernes', now() + interval '2 days', 'Green Sport Guadix', 4
from public.sports where code = 'padel';

-- 2
select is((select created_by from public.americanos where id = 'a8100000-0000-0000-0000-000000000001'),
  'a8000000-0000-0000-0000-000000000001'::uuid, 'Quien lo crea es quien organiza');

insert into public.americano_players (id, americano_id, guest_name) values
  ('a8200000-0000-0000-0000-000000000001', 'a8100000-0000-0000-0000-000000000001', 'Invitada Uno'),
  ('a8200000-0000-0000-0000-000000000002', 'a8100000-0000-0000-0000-000000000001', 'Invitado Dos');
-- 3
select is((select count(*)::int from public.americano_players where americano_id = 'a8100000-0000-0000-0000-000000000001'), 2,
  'Se pueden añadir invitados sin cuenta');

-- Otro usuario no puede tocar el americano, pero sí apuntarse
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 4
select throws_ok(
  $$ insert into public.americano_players (americano_id, guest_name) values ('a8100000-0000-0000-0000-000000000001', 'Colado') $$,
  '42501', null, 'Solo quien organiza añade jugadores a mano'
);
-- 5
select lives_ok($$ select public.join_americano('a8100000-0000-0000-0000-000000000001') $$, 'Un usuario se apunta solo');
-- 6
select throws_ok($$ select public.join_americano('a8100000-0000-0000-0000-000000000001') $$, 'P0001', 'already_joined', 'No dos veces');

select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select public.join_americano('a8100000-0000-0000-0000-000000000001');
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
-- 7
select throws_ok($$ select public.join_americano('a8100000-0000-0000-0000-000000000001') $$, 'P0001', 'americano_full', 'Respeta el máximo de jugadores');

-- Partido de la ronda 1 y marcador
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.americano_matches (americano_id, round, court, team1_p1, team1_p2, team2_p1, team2_p2)
select 'a8100000-0000-0000-0000-000000000001', 1, 1,
  'a8200000-0000-0000-0000-000000000001', 'a8200000-0000-0000-0000-000000000002',
  (select id from public.americano_players where user_id = 'a8000000-0000-0000-0000-000000000001'),
  (select id from public.americano_players where user_id = 'a8000000-0000-0000-0000-000000000002');
-- 8
select throws_ok(
  $$ update public.americano_matches set score1 = 20, score2 = 10 where americano_id = 'a8100000-0000-0000-0000-000000000001' $$,
  '23514', 'invalid_score', 'El marcador no puede pasar de los puntos del partido'
);
-- 9
select lives_ok(
  $$ update public.americano_matches set score1 = 13, score2 = 11 where americano_id = 'a8100000-0000-0000-0000-000000000001' $$,
  'Quien organiza anota 13-11'
);
-- 10
select is(jsonb_array_length(public.get_americano('a8100000-0000-0000-0000-000000000001') -> 'players'), 4, 'La ficha muestra a los cuatro jugadores');

-- Rankings ---------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true); -- como administrador, sin sesión de usuario
insert into public.player_sport_profiles (user_id, sport_id, level, level_source, matches_played)
select u, s.id, l, 'computed', 3
from public.sports s, (values ('a8000000-0000-0000-0000-000000000003'::uuid, 6.90), ('a8000000-0000-0000-0000-000000000002'::uuid, 2.10)) v(u, l)
where s.code = 'padel';
set local role anon;
-- 11
select is(
  (select (x ->> 'name') from jsonb_array_elements(public.get_rankings('level', 500)) x where (x ->> 'user_id')::uuid = 'a8000000-0000-0000-0000-000000000003'),
  'Top',
  'El ranking por nivel es público'
);
-- 12
select ok(
  (select (x ->> 'position')::int from jsonb_array_elements(public.get_rankings('level', 500)) x where (x ->> 'user_id')::uuid = 'a8000000-0000-0000-0000-000000000003')
  < (select (x ->> 'position')::int from jsonb_array_elements(public.get_rankings('level', 500)) x where (x ->> 'user_id')::uuid = 'a8000000-0000-0000-0000-000000000002'),
  'Más nivel, mejor posición'
);

-- Estadísticas del club: solo su equipo ------------------------------------------------------
reset role;
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('a8300000-0000-0000-0000-000000000001', 'Club Stats', 'club-stats', 'ES', 'Europe/Madrid', 'EUR');
insert into public.organization_members (organization_id, user_id, role)
values ('a8300000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001', 'owner')
on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 13
select throws_ok($$ select public.get_club_stats('a8300000-0000-0000-0000-000000000001', 30) $$, '42501', 'forbidden', 'Las estadísticas son del club');
select set_config('request.jwt.claims', '{"sub":"a8000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
-- 14
select is((public.get_club_stats('a8300000-0000-0000-0000-000000000001', 30) ->> 'bookings')::int, 0, 'El club ve sus estadísticas');

select * from finish();
rollback;
