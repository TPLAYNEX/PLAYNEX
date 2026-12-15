-- Pruebas de la fase 7: torneos (inscripción, cuadro, resultados y horario).
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- Escenario: club verificado con su dueña y siete jugadores con nivel
insert into auth.users (id, email, raw_user_meta_data) values
  ('a7000000-0000-0000-0000-000000000000', 'duena@test.playnex', '{"display_name":"Dueña"}'),
  ('a7000000-0000-0000-0000-000000000001', 'p1@test.playnex', '{"display_name":"P1"}'),
  ('a7000000-0000-0000-0000-000000000002', 'p2@test.playnex', '{"display_name":"P2"}'),
  ('a7000000-0000-0000-0000-000000000003', 'p3@test.playnex', '{"display_name":"P3"}'),
  ('a7000000-0000-0000-0000-000000000004', 'p4@test.playnex', '{"display_name":"P4"}'),
  ('a7000000-0000-0000-0000-000000000005', 'p5@test.playnex', '{"display_name":"P5"}'),
  ('a7000000-0000-0000-0000-000000000006', 'p6@test.playnex', '{"display_name":"P6"}'),
  ('a7000000-0000-0000-0000-000000000007', 'p7@test.playnex', '{"display_name":"P7"}'),
  ('a7000000-0000-0000-0000-000000000008', 'p8@test.playnex', '{"display_name":"P8"}'),
  ('a7000000-0000-0000-0000-000000000009', 'pro@test.playnex', '{"display_name":"Pro"}');

insert into public.player_sport_profiles (user_id, sport_id, level)
select u.id, s.id, case when u.id = 'a7000000-0000-0000-0000-000000000009' then 6.8 else 3.0 end
from auth.users u, public.sports s
where s.code = 'padel' and u.email like 'p%@test.playnex';

insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('a7100000-0000-0000-0000-000000000001', 'Club Torneos', 'club-torneos', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = 'a7100000-0000-0000-0000-000000000001';
insert into public.organization_members (organization_id, user_id, role)
values ('a7100000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000000', 'owner')
on conflict do nothing;
insert into public.venues (id, organization_id, name, city)
values ('a7200000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', 'Sede', 'Guadix');
insert into public.courts (id, organization_id, venue_id, sport_id, name)
select 'a7300000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', 'a7200000-0000-0000-0000-000000000001', s.id, 'Central'
from public.sports s where s.code = 'padel';

create temporary table ids (k text primary key, v uuid) on commit drop;
grant select, insert, update on ids to authenticated, anon;

set local role authenticated;

-- La dueña crea el torneo (borrador) y una categoría para 4 parejas ------------------
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
insert into public.tournaments (id, organization_id, sport_id, name, starts_on, ends_on)
select 'a7400000-0000-0000-0000-000000000001', 'a7100000-0000-0000-0000-000000000001', id, 'Open de Navidad', current_date + 20, current_date + 21
from public.sports where code = 'padel';
insert into public.tournament_categories (id, tournament_id, name, level_min, level_max, max_teams, format)
values ('a7500000-0000-0000-0000-000000000001', 'a7400000-0000-0000-0000-000000000001', '3ª', 2.5, 4.0, 4, 'knockout');

-- 1
select is(
  (select organization_id from public.tournament_categories where id = 'a7500000-0000-0000-0000-000000000001'),
  'a7100000-0000-0000-0000-000000000001'::uuid,
  'La categoría pertenece al club del torneo'
);

-- 2: en borrador no admite inscripciones
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'p2@test.playnex') $$,
  'P0001', 'registration_closed', 'Un torneo en borrador no admite inscripciones'
);
-- 3: un jugador no puede crear torneos en un club ajeno
select throws_ok(
  $$ insert into public.tournaments (organization_id, sport_id, name, starts_on, ends_on)
     select 'a7100000-0000-0000-0000-000000000001', id, 'Pirata', current_date, current_date from public.sports where code = 'padel' $$,
  '42501', null, 'Solo el club crea sus torneos'
);
-- 4: el borrador es invisible para el público
select is((select count(*)::int from public.tournaments where id = 'a7400000-0000-0000-0000-000000000001'), 0, 'El borrador no se ve fuera del club');

-- Se publica
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
update public.tournaments set status = 'published' where id = 'a7400000-0000-0000-0000-000000000001';

set local role anon;
-- 5
select ok(public.get_tournament('a7400000-0000-0000-0000-000000000001') is not null, 'Publicado, cualquiera lo ve (también sin cuenta)');
set local role authenticated;

-- Inscripciones ------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
-- 6
select throws_ok(
  $$ select public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'nadie@test.playnex') $$,
  'P0001', 'partner_not_found', 'La pareja debe tener cuenta en PuntoLab'
);
-- 7
select throws_ok(
  $$ select public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'pro@test.playnex') $$,
  'P0001', 'level_out_of_range', 'Los dos jugadores deben estar en el nivel de la categoría'
);
-- 8
select lives_ok(
  $$ insert into ids select 't1', public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'P2@test.playnex') $$,
  'Una pareja se inscribe con el email de su compañero'
);
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
-- 9
select throws_ok(
  $$ select public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'p3@test.playnex') $$,
  'P0001', 'already_registered', 'Un jugador no puede estar en dos parejas de la misma categoría'
);

select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
insert into ids select 't2', public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'p4@test.playnex');
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
insert into ids select 't3', public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'p6@test.playnex');
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000007","role":"authenticated"}', true);
insert into ids select 't4', public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'p8@test.playnex');

-- 10: categoría llena
reset role;
insert into auth.users (id, email) values ('a7000000-0000-0000-0000-000000000010', 'extra@test.playnex'), ('a7000000-0000-0000-0000-000000000011', 'extra2@test.playnex');
insert into public.player_sport_profiles (user_id, sport_id, level)
select u, s.id, 3 from public.sports s, (values ('a7000000-0000-0000-0000-000000000010'::uuid), ('a7000000-0000-0000-0000-000000000011'::uuid)) v(u) where s.code = 'padel';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000010","role":"authenticated"}', true);
select throws_ok(
  $$ select public.register_tournament_team('a7500000-0000-0000-0000-000000000001', 'extra2@test.playnex') $$,
  'P0001', 'category_full', 'No se pasa del máximo de parejas'
);

-- Cuadro: semifinales t1-t4 y t2-t3, final pendiente -------------------------------------
-- 11: un jugador no puede generar el cuadro
select throws_ok(
  $$ select public.save_tournament_draw('a7500000-0000-0000-0000-000000000001', '[{"phase":"knockout","round":1,"position":0}]') $$,
  '42501', 'forbidden', 'Solo el club genera el cuadro'
);

select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
-- 12
select is(
  public.save_tournament_draw('a7500000-0000-0000-0000-000000000001', jsonb_build_array(
    jsonb_build_object('phase','knockout','round',1,'position',0,'team1_id',(select v from ids where k='t1'),'team2_id',(select v from ids where k='t4')),
    jsonb_build_object('phase','knockout','round',1,'position',1,'team1_id',(select v from ids where k='t2'),'team2_id',(select v from ids where k='t3')),
    jsonb_build_object('phase','knockout','round',2,'position',0,'team1_source','W1-0','team2_source','W1-1')
  )),
  3,
  'El club guarda el cuadro'
);
-- 13: equipos ajenos no entran en el cuadro
select throws_ok(
  $$ select public.save_tournament_draw('a7500000-0000-0000-0000-000000000001',
       '[{"phase":"knockout","round":1,"position":0,"team1_id":"a7000000-0000-0000-0000-000000000001"}]') $$,
  'P0001', 'invalid_draw', 'Solo parejas inscritas en la categoría'
);
-- 14: con el cuadro hecho, ya no hay bajas
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.withdraw_tournament_team((select v from ids where k = 't1')) $$,
  'P0001', 'draw_generated', 'Con el cuadro generado no se puede dar de baja'
);
-- 15: un jugador no anota resultados
select throws_ok(
  $$ select public.record_tournament_result((select id from public.tournament_matches where round = 1 and position = 0 and category_id = 'a7500000-0000-0000-0000-000000000001'), '[[6,1],[6,1]]') $$,
  '42501', 'forbidden', 'Los resultados los anota el club'
);

-- Resultados: ganan t1 y t3 → final t1 vs t3
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
select public.record_tournament_result(
  (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 1 and position = 0), '[[6,2],[6,3]]');
select public.record_tournament_result(
  (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 1 and position = 1), '[[4,6],[3,6]]');
-- 16
select is(
  (select array[team1_id, team2_id] from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 2),
  array[(select v from ids where k = 't1'), (select v from ids where k = 't3')],
  'Los ganadores pasan solos a la final'
);
-- 17
select is((select status::text from public.tournaments where id = 'a7400000-0000-0000-0000-000000000001'), 'in_progress', 'Con el primer resultado el torneo pasa a «en juego»');

-- Final: gana t3. Cambiar una semifinal que ya mandó a alguien a una final jugada no se permite
select public.record_tournament_result(
  (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 2), '[[6,7],[6,4],[4,6]]');
-- 18
select throws_ok(
  $$ select public.record_tournament_result(
       (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 1 and position = 0), '[[2,6],[3,6]]') $$,
  'P0001', 'next_match_played', 'No se cambia un resultado que ya decidió una ronda jugada'
);

-- Horario: pista del club sí, pista de otro club no
-- 19
select is(
  public.schedule_tournament_matches('a7400000-0000-0000-0000-000000000001', jsonb_build_array(jsonb_build_object(
    'id', (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 2),
    'court_id', 'a7300000-0000-0000-0000-000000000001', 'scheduled_at', '2026-12-27T17:00:00Z'))),
  1,
  'El club asigna pista y hora'
);
-- 20
select throws_ok(
  $$ select public.schedule_tournament_matches('a7400000-0000-0000-0000-000000000001', jsonb_build_array(jsonb_build_object(
       'id', (select id from public.tournament_matches where category_id = 'a7500000-0000-0000-0000-000000000001' and round = 2),
       'court_id', gen_random_uuid(), 'scheduled_at', null))) $$,
  'P0001', 'court_unavailable', 'Solo pistas del propio club'
);

select * from finish();
rollback;
