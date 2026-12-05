-- Pruebas de la fase 4: reservas.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- Escenario: club verificado, 2 pistas, abierto 09:00–23:00, 20 €/h y 30 €/h
-- en la pista 2 de 18:00 a 23:00. Reservas a 2 días vista (hora de Madrid).
insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-0000-0000-000000000001', 'duena@test.playnex', '{"display_name":"Dueña"}'),
  ('e0000000-0000-0000-0000-000000000002', 'jugador@test.playnex', '{"display_name":"Juan J."}'),
  ('e0000000-0000-0000-0000-000000000003', 'otra@test.playnex', '{"display_name":"Otra"}');

insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('f0000000-0000-0000-0000-000000000001', 'Club Reservas', 'club-reservas', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = 'f0000000-0000-0000-0000-000000000001';
insert into public.organization_members (organization_id, user_id, role)
values ('f0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'owner');
insert into public.venues (id, organization_id, name, city)
values ('f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'Sede', 'Guadix');
insert into public.venue_opening_hours (venue_id, organization_id, weekday, opens_at, closes_at)
select 'f1000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', d, '09:00', '23:00'
from generate_series(1, 7) d;
insert into public.courts (id, organization_id, venue_id, sport_id, name)
select x.id, 'f0000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', s.id, x.name
from public.sports s,
     (values ('f2000000-0000-0000-0000-000000000001'::uuid, 'Pista 1'), ('f2000000-0000-0000-0000-000000000002'::uuid, 'Pista 2')) x(id, name)
where s.code = 'padel';
insert into public.price_rules (organization_id, court_id, name, weekdays, starts_at, ends_at, price_per_hour_cents) values
  ('f0000000-0000-0000-0000-000000000001', null, 'General', '{1,2,3,4,5,6,7}', '09:00', '23:00', 2000),
  ('f0000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002', 'Punta P2', '{1,2,3,4,5,6,7}', '18:00', '23:00', 3000);

create temporary table t (k text primary key, v timestamptz) on commit drop;
insert into t values
  ('d10', ((current_date + 2) + time '10:00') at time zone 'Europe/Madrid'),
  ('d1030', ((current_date + 2) + time '10:30') at time zone 'Europe/Madrid'),
  ('d1115', ((current_date + 2) + time '11:15') at time zone 'Europe/Madrid'),
  ('d19', ((current_date + 2) + time '19:00') at time zone 'Europe/Madrid'),
  ('d22', ((current_date + 2) + time '22:00') at time zone 'Europe/Madrid'),
  ('d08', ((current_date + 2) + time '08:00') at time zone 'Europe/Madrid'),
  ('far', ((current_date + 40) + time '10:00') at time zone 'Europe/Madrid'),
  ('past', now() - interval '1 hour');
grant select on t to authenticated, anon;

-- El jugador reserva ---------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

create temporary table ids (k text primary key, v uuid) on commit drop;

-- 1. Reserva válida de 90 min
select lives_ok(
  $$ insert into ids select 'b1', public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd10'), 90) $$,
  'Un jugador puede reservar una franja libre'
);

-- 2. Precio calculado en el servidor: 20 €/h × 1,5 h
select is(
  (select price_cents from public.bookings where id = (select v from ids where k = 'b1')),
  3000,
  'El precio lo calcula la base de datos (90 min a 20 €/h = 30 €)'
);

-- 3. Solape en la misma pista
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd1030'), 60) $$,
  'P0001', 'slot_taken',
  'Una pista no se puede reservar dos veces a la misma hora'
);

-- 4. Misma hora en otra pista: sí
select lives_ok(
  $$ insert into ids select 'b2', public.create_booking('f2000000-0000-0000-0000-000000000002', (select v from t where k = 'd1030'), 60) $$,
  'La misma hora en otra pista sí está libre'
);

-- 5. Tarifa específica de la pista 2 por la tarde: 30 €/h
insert into ids select 'b3', public.create_booking('f2000000-0000-0000-0000-000000000002', (select v from t where k = 'd19'), 60);
select is(
  (select price_cents from public.bookings where id = (select v from ids where k = 'b3')),
  3000,
  'Se aplica la tarifa propia de la pista en hora punta'
);

-- 6–11. Reglas del club
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd1115'), 60) $$,
  'P0001', 'invalid_start', 'Solo se empieza en los tramos del club (cada 30 min)'
);
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd22'), 90) $$,
  'P0001', 'outside_hours', 'No se puede terminar después del cierre'
);
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd08'), 60) $$,
  'P0001', 'outside_hours', 'No se puede empezar antes de la apertura'
);
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd19'), 45) $$,
  'P0001', 'invalid_duration', 'Solo duraciones permitidas por el club'
);
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'far'), 60) $$,
  'P0001', 'too_far', 'No se puede reservar más allá de la antelación máxima'
);
select throws_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'past'), 60) $$,
  'P0001', null, 'No se puede reservar en el pasado'
);

-- 12. Nadie escribe la tabla directamente
select throws_ok(
  $$ insert into public.bookings (organization_id, court_id, starts_at, ends_at, price_cents)
     values ('f0000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001',
             (select v from t where k = 'd19'), (select v from t where k = 'd19') + interval '1 hour', 0) $$,
  '42501', null, 'No se puede insertar una reserva saltándose las reglas'
);

-- Otra jugadora --------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000003","role":"authenticated"}', true);

-- 13. No ve reservas ajenas
select is((select count(*)::int from public.bookings), 0, 'Un jugador no ve las reservas de otros');

-- 14. Pero sí qué franjas están ocupadas (sin datos personales)
select is(
  (select count(*)::int from public.get_court_availability('f0000000-0000-0000-0000-000000000001',
     (select v from t where k = 'd08'), (select v from t where k = 'd08') + interval '1 day')),
  3,
  'La disponibilidad muestra los huecos ocupados'
);

-- 15. No puede cancelar la reserva de otro
select throws_ok(
  $$ select public.cancel_booking((select v from ids where k = 'b1')) $$,
  '42501', null, 'Nadie puede cancelar la reserva de otro jugador'
);

-- El jugador cancela ---------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

-- 16. Cancelación con 2 días de antelación: gratuita
select is(
  public.cancel_booking((select v from ids where k = 'b1')) ->> 'refund_percent',
  '100',
  'Cancelar con antelación devuelve el 100 %'
);

-- 17. La franja queda libre de nuevo
select lives_ok(
  $$ select public.create_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd1030'), 60) $$,
  'Tras cancelar, la franja vuelve a estar libre'
);

-- La dueña del club ------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 18. Bloquea una pista para una clase
select lives_ok(
  $$ select public.create_club_booking('f2000000-0000-0000-0000-000000000001', (select v from t where k = 'd19'), 60, 'block', 'Clase de iniciación') $$,
  'El club puede bloquear pistas para clases'
);

-- 19. La agenda del club muestra quién reservó
select ok(
  exists (select 1 from public.get_club_agenda('f0000000-0000-0000-0000-000000000001',
            (select v from t where k = 'd08'), (select v from t where k = 'd08') + interval '1 day') where who = 'Juan J.'),
  'La agenda del club muestra el nombre del jugador'
);

-- 20. Un jugador no puede crear reservas «de club»
select set_config('request.jwt.claims', '{"sub":"e0000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok(
  $$ select public.create_club_booking('f2000000-0000-0000-0000-000000000002', (select v from t where k = 'd22'), 60, 'booking', 'Yo') $$,
  '42501', null, 'Un jugador no puede usar la agenda del club'
);

select * from finish();
rollback;
