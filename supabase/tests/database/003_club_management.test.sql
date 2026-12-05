-- Pruebas de la fase 3: configuración del club y equipo.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000001', 'owner@test.playnex', '{"display_name":"Olga"}'),
  ('a0000000-0000-0000-0000-000000000002', 'ajeno@test.playnex', '{"display_name":"Ajeno"}'),
  ('a0000000-0000-0000-0000-000000000003', 'gerente@test.playnex', '{"display_name":"Gema"}'),
  ('a0000000-0000-0000-0000-000000000004', 'admin3@test.playnex', '{"display_name":"Admin"}');
insert into public.platform_roles (user_id, role) values ('a0000000-0000-0000-0000-000000000004', 'super_admin');

-- La owner crea su club y su configuración ----------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('b0000000-0000-0000-0000-000000000001', 'Club Olga', 'club-olga', 'ES', 'Europe/Madrid', 'EUR');

-- 1. Ajustes de reserva creados automáticamente
select is(
  (select durations from public.booking_settings where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  '{60,90,120}'::smallint[],
  'Cada club nuevo recibe ajustes de reserva por defecto'
);

insert into public.venues (id, organization_id, name, city)
values ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Sede central', 'Guadix');

-- 2. La hija toma la organización de su sede, aunque se envíe otra
insert into public.venue_opening_hours (venue_id, organization_id, weekday, opens_at, closes_at)
values ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000009', 1, '09:00', '24:00');
select is(
  (select organization_id from public.venue_opening_hours where venue_id = 'c0000000-0000-0000-0000-000000000001'),
  'b0000000-0000-0000-0000-000000000001'::uuid,
  'El horario siempre pertenece al club de su sede'
);

-- 3. Horario imposible
select throws_ok(
  $$ insert into public.venue_opening_hours (venue_id, organization_id, weekday, opens_at, closes_at)
     values ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 2, '22:00', '09:00') $$,
  '23514', null,
  'El cierre debe ser posterior a la apertura'
);

insert into public.courts (id, organization_id, venue_id, sport_id, name)
select 'd0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001',
       'c0000000-0000-0000-0000-000000000001', id, 'Pista 1'
from public.sports where code = 'padel';

insert into public.price_rules (organization_id, court_id, name, weekdays, starts_at, ends_at, price_per_hour_cents)
values ('b0000000-0000-0000-0000-000000000001', null, 'General', '{1,2,3,4,5,6,7}', '09:00', '24:00', 2000);

-- 4. Tarifa creada
select is(
  (select count(*)::int from public.price_rules where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  1,
  'La owner puede crear tarifas'
);

-- 5. Día de la semana inválido
select throws_ok(
  $$ insert into public.price_rules (organization_id, name, weekdays, starts_at, ends_at, price_per_hour_cents)
     values ('b0000000-0000-0000-0000-000000000001', 'Mala', '{8}', '09:00', '10:00', 100) $$,
  '23514', null,
  'Los días de la tarifa van del 1 al 7'
);

-- 6. Añadir a la gerente por email
select is(
  public.add_organization_member('b0000000-0000-0000-0000-000000000001', 'GERENTE@test.playnex', 'manager'),
  'ok',
  'La owner añade miembros por email (sin distinguir mayúsculas)'
);

-- 7. Email que no existe
select is(
  public.add_organization_member('b0000000-0000-0000-0000-000000000001', 'nadie@test.playnex', 'staff'),
  'not_found',
  'Un email sin cuenta devuelve not_found'
);

-- 8. Lista del equipo con emails para quien gestiona
select is(
  (select count(email)::int from public.list_organization_members('b0000000-0000-0000-0000-000000000001')),
  2,
  'La owner ve el equipo con sus emails'
);

-- Un usuario ajeno -------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

-- 9. No ve la configuración de un club sin verificar
select is(
  (select count(*)::int from public.courts where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  0,
  'La configuración de un club pendiente no es pública'
);

-- 10. No puede crear pistas en un club ajeno
select throws_ok(
  $$ insert into public.courts (organization_id, venue_id, sport_id, name)
     select 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', id, 'Intrusa'
     from public.sports where code = 'padel' $$,
  '42501', null,
  'Nadie ajeno puede crear pistas'
);

-- 11. No puede añadirse al equipo
select is(
  public.add_organization_member('b0000000-0000-0000-0000-000000000001', 'ajeno@test.playnex', 'owner'),
  'forbidden',
  'Un usuario ajeno no puede añadir miembros'
);

-- 12. No ve la lista del equipo
select is(
  (select count(*)::int from public.list_organization_members('b0000000-0000-0000-0000-000000000001')),
  0,
  'Un usuario ajeno no ve el equipo'
);

-- La gerente --------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000003","role":"authenticated"}', true);

-- 13. Puede cambiar precios
update public.price_rules set price_per_hour_cents = 2400 where organization_id = 'b0000000-0000-0000-0000-000000000001';
select is(
  (select price_per_hour_cents from public.price_rules where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  2400,
  'La gerente puede cambiar precios'
);

-- 14. Pero no añadir miembros
select is(
  public.add_organization_member('b0000000-0000-0000-0000-000000000001', 'ajeno@test.playnex', 'staff'),
  'forbidden',
  'Solo la owner gestiona el equipo'
);

-- La plataforma verifica el club -----------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
update public.organizations set status = 'active' where id = 'b0000000-0000-0000-0000-000000000001';

-- Visitante sin cuenta ------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;

-- 15–16. Un club verificado muestra pistas y precios a cualquiera
select is(
  (select count(*)::int from public.courts where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  1,
  'Las pistas de un club verificado son públicas'
);
select is(
  (select price_per_hour_cents from public.price_rules where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  2400,
  'Los precios de un club verificado son públicos'
);

-- 17. Pero nunca el equipo
select is(
  (select count(*)::int from public.organization_members where organization_id = 'b0000000-0000-0000-0000-000000000001'),
  0,
  'El equipo nunca es público'
);

select * from finish();
rollback;
