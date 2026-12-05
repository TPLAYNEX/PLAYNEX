-- Pruebas de la fase 6: partidos abiertos, resultados y nivel dinámico.
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

-- Escenario: club verificado con una pista y cinco jugadores con nivel.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a6000000-0000-0000-0000-000000000001', 'ana@test.playnex', '{"display_name":"Ana"}'),
  ('a6000000-0000-0000-0000-000000000002', 'bea@test.playnex', '{"display_name":"Bea"}'),
  ('a6000000-0000-0000-0000-000000000003', 'carlos@test.playnex', '{"display_name":"Carlos"}'),
  ('a6000000-0000-0000-0000-000000000004', 'dani@test.playnex', '{"display_name":"Dani"}'),
  ('a6000000-0000-0000-0000-000000000005', 'eva@test.playnex', '{"display_name":"Eva"}'),
  ('a6000000-0000-0000-0000-000000000006', 'sinnivel@test.playnex', '{"display_name":"Sin nivel"}');

insert into public.player_sport_profiles (user_id, sport_id, level)
select u.id, s.id, u.level
from public.sports s,
     (values ('a6000000-0000-0000-0000-000000000001'::uuid, 3.00),
             ('a6000000-0000-0000-0000-000000000002'::uuid, 3.00),
             ('a6000000-0000-0000-0000-000000000003'::uuid, 3.00),
             ('a6000000-0000-0000-0000-000000000004'::uuid, 3.00),
             ('a6000000-0000-0000-0000-000000000005'::uuid, 6.50)) u(id, level)
where s.code = 'padel';

insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('a6100000-0000-0000-0000-000000000001', 'Club Partidos', 'club-partidos', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = 'a6100000-0000-0000-0000-000000000001';
insert into public.venues (id, organization_id, name, city)
values ('a6200000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'Sede', 'Guadix');
insert into public.venue_opening_hours (venue_id, organization_id, weekday, opens_at, closes_at)
select 'a6200000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', d, '09:00', '23:00'
from generate_series(1, 7) d;
insert into public.courts (id, organization_id, venue_id, sport_id, name)
select 'a6300000-0000-0000-0000-000000000001', 'a6100000-0000-0000-0000-000000000001', 'a6200000-0000-0000-0000-000000000001', s.id, 'Pista 1'
from public.sports s where s.code = 'padel';
insert into public.price_rules (organization_id, name, weekdays, starts_at, ends_at, price_per_hour_cents)
values ('a6100000-0000-0000-0000-000000000001', 'General', '{1,2,3,4,5,6,7}', '09:00', '23:00', 2000);

create temporary table t (k text primary key, v timestamptz) on commit drop;
insert into t values
  ('d10', ((current_date + 2) + time '10:00') at time zone 'Europe/Madrid'),
  ('d18', ((current_date + 2) + time '18:00') at time zone 'Europe/Madrid');
create temporary table ids (k text primary key, v uuid) on commit drop;
grant select, insert on t, ids to authenticated;

set local role authenticated;

-- Ana abre un partido en la pista del club ---------------------------------------
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 1
select lives_ok(
  $$ insert into ids select 'm1', public.create_match((select v from t where k = 'd10'), 90, 2.5, 4.0, 'a6300000-0000-0000-0000-000000000001') $$,
  'Un jugador abre un partido reservando la pista'
);
-- 2
select is(
  (select status::text from public.bookings where id = (select booking_id from public.matches where id = (select v from ids where k = 'm1'))),
  'confirmed',
  'El partido reserva la pista a nombre del creador'
);
-- 3
select is(
  (select price_per_player_cents from public.matches where id = (select v from ids where k = 'm1')),
  750,
  'El precio por jugador es la cuarta parte de la reserva (30 € / 4)'
);
-- 4
select throws_ok(
  $$ select public.create_match((select v from t where k = 'd18'), 90, 4.5, 6.0, 'a6300000-0000-0000-0000-000000000001') $$,
  'P0001', 'level_out_of_range',
  'El creador debe estar dentro del rango de nivel que pide'
);
-- 5
select throws_ok(
  $$ select public.create_match((select v from t where k = 'd18'), 90, 2.0, 4.0, null, '') $$,
  'P0001', 'location_required',
  'Sin pista, hace falta indicar el lugar'
);
-- 6
select throws_ok(
  $$ insert into public.matches (sport_id, location_name, starts_at, ends_at, level_min, level_max, created_by)
     select id, 'X', now() + interval '1 day', now() + interval '25 hours', 1, 2, 'a6000000-0000-0000-0000-000000000001'
     from public.sports where code = 'padel' $$,
  '42501', null,
  'Nadie puede escribir directamente en la tabla de partidos'
);

-- Se apuntan Bea (equipo 1) y Carlos (equipo 2) --------------------------------------
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 7
select lives_ok($$ select public.join_match((select v from ids where k = 'm1'), 1::smallint) $$, 'Bea se une al equipo 1');
-- 8
select throws_ok(
  $$ select public.join_match((select v from ids where k = 'm1'), 2::smallint) $$,
  'P0001', 'already_joined', 'No se puede unir dos veces'
);

select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
-- 9
select throws_ok(
  $$ select public.join_match((select v from ids where k = 'm1'), 1::smallint) $$,
  'P0001', 'team_full', 'Un equipo de pádel tiene dos jugadores'
);
select public.join_match((select v from ids where k = 'm1'), 2::smallint);

-- Eva (6,50) no entra en un partido de 2,5–4; el que no tiene nivel, tampoco
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
-- 10
select throws_ok(
  $$ select public.join_match((select v from ids where k = 'm1'), 2::smallint) $$,
  'P0001', 'level_out_of_range', 'Fuera del rango de nivel no se puede unir'
);
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
-- 11
select throws_ok(
  $$ select public.join_match((select v from ids where k = 'm1'), 2::smallint) $$,
  'P0001', 'no_level', 'Hace falta tener nivel para unirse'
);

-- Dani completa el partido -------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select public.join_match((select v from ids where k = 'm1'), 2::smallint);
-- 12
select is(
  (select status::text from public.matches where id = (select v from ids where k = 'm1')),
  'full',
  'Con cuatro jugadores el partido queda completo'
);
-- 13
select lives_ok($$ select public.leave_match((select v from ids where k = 'm1')) $$, 'Un jugador puede salir antes de empezar');
-- 14
select is(
  (select status::text from public.matches where id = (select v from ids where k = 'm1')),
  'open',
  'Al salir alguien, el partido vuelve a estar abierto'
);
select public.join_match((select v from ids where k = 'm1'), 2::smallint);

-- 15: el creador no puede salir
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.leave_match((select v from ids where k = 'm1')) $$,
  'P0001', 'creator_cannot_leave', 'El creador no sale: cancela el partido'
);
-- 16: no se puede anotar resultado antes de jugar
select throws_ok(
  $$ select public.submit_match_result((select v from ids where k = 'm1'), '[[6,3],[6,4]]') $$,
  'P0001', 'not_started', 'El resultado se anota después de empezar'
);

-- El partido se juega (lo movemos al pasado como administrador) -------------------------
reset role;
update public.matches set starts_at = now() - interval '2 hours', ends_at = now() - interval '30 minutes'
where id = (select v from ids where k = 'm1');
set local role authenticated;

-- 17: marcador imposible
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.submit_match_result((select v from ids where k = 'm1'), '[[6,5],[6,4]]') $$,
  'P0001', 'invalid_score', 'Un 6-5 no es un set válido'
);
-- 18: Ana (equipo 1) anota 6-3 6-4
select lives_ok(
  $$ select public.submit_match_result((select v from ids where k = 'm1'), '[[6,3],[6,4]]') $$,
  'Un equipo anota el resultado'
);
-- 19: su compañera no puede confirmarlo
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$ select public.confirm_match_result((select v from ids where k = 'm1')) $$,
  'P0001', 'other_team_must_confirm', 'Lo confirma el equipo contrario'
);
-- 20: Eva no juega: no puede tocar el resultado
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select throws_ok(
  $$ select public.confirm_match_result((select v from ids where k = 'm1')) $$,
  '42501', 'not_a_player', 'Solo los jugadores del partido gestionan el resultado'
);
-- 21: Carlos (equipo 2) confirma
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select lives_ok($$ select public.confirm_match_result((select v from ids where k = 'm1')) $$, 'El rival confirma el resultado');

-- Nivel: igualados (3,00 vs 3,00) → esperado 0,5; margen 1 + 5/16; K 0,30
-- cambio = 0,30 × 1,3125 × 0,5 = 0,196875 → 3,20 los ganadores y 2,80 los perdedores
-- (los niveles de otros jugadores solo los ve su dueño: se comprueban como administrador)
reset role;
-- 22
select is(
  (select level from public.player_sport_profiles where user_id = 'a6000000-0000-0000-0000-000000000001'),
  3.20::numeric(3, 2),
  'Los ganadores suben de nivel'
);
-- 23
select is(
  (select level from public.player_sport_profiles where user_id = 'a6000000-0000-0000-0000-000000000004'),
  2.80::numeric(3, 2),
  'Los perdedores bajan de nivel'
);
set local role authenticated;
-- 24
select is(
  (select matches_played || '/' || level_source from public.player_sport_profiles where user_id = 'a6000000-0000-0000-0000-000000000003'),
  '1/computed',
  'El partido cuenta y el nivel pasa a ser calculado'
);
-- 25: ya no puede autoevaluarse
select throws_ok(
  $$ update public.player_sport_profiles set level = 5 where user_id = 'a6000000-0000-0000-0000-000000000003' $$,
  '42501', null,
  'Tras jugar, el nivel ya no se puede cambiar a mano'
);

-- 26: si el club cancela la reserva de un partido abierto, el partido se cancela
select set_config('request.jwt.claims', '{"sub":"a6000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
insert into ids select 'm2', public.create_match((select v from t where k = 'd18'), 60, 2.0, 4.0, 'a6300000-0000-0000-0000-000000000001');
reset role;
update public.bookings set status = 'cancelled'
where id = (select booking_id from public.matches where id = (select v from ids where k = 'm2'));
select is(
  (select status::text from public.matches where id = (select v from ids where k = 'm2')),
  'cancelled',
  'Cancelar la reserva de la pista cancela el partido'
);

select * from finish();
rollback;
