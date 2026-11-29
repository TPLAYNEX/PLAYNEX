-- Pruebas de seguridad: aislamiento entre organizaciones y roles.
-- Se ejecutan con `supabase test db` (pgTAP). Todo ocurre dentro de una
-- transacción que se deshace al final: no deja datos.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

-- Usuarios de prueba ------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'ana@test.playnex', '{"display_name":"Ana"}'),
  ('22222222-2222-2222-2222-222222222222', 'beto@test.playnex', '{"display_name":"Beto"}'),
  ('33333333-3333-3333-3333-333333333333', 'admin@test.playnex', '{"display_name":"Admin"}');

insert into public.platform_roles (user_id, role)
values ('33333333-3333-3333-3333-333333333333', 'super_admin');

-- 1. El registro crea el perfil automáticamente
select is(
  (select count(*)::int from public.profiles
   where id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')),
  2,
  'Al registrarse, cada usuario recibe su perfil'
);

-- Ana crea un club ---------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

insert into public.organizations (id, name, slug, country_code, time_zone, currency, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Club Ana', 'club-ana', 'ES', 'Europe/Madrid', 'EUR', 'active');

-- 2. Aunque intente crearlo activo, nace pendiente
select is(
  (select status::text from public.organizations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  'pending',
  'Un club nuevo siempre nace en estado pending'
);

-- 3. Ana queda como owner
select is(
  (select role::text from public.organization_members
   where organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
     and user_id = '11111111-1111-1111-1111-111111111111'),
  'owner',
  'Quien crea el club pasa a ser su owner'
);

-- 4. Ana no puede autoverificar su club
select throws_ok(
  $$ update public.organizations set status = 'active'
     where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' $$,
  '42501',
  null,
  'El owner no puede cambiar el estado de su club'
);

-- 5. Ana sí puede editar los datos de su club
update public.organizations set phone = '+34 600 000 000'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select is(
  (select phone from public.organizations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  '+34 600 000 000',
  'El owner puede editar los datos de su club'
);

-- 6. Ana no puede quitarse como único owner
select throws_ok(
  $$ delete from public.organization_members
     where organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
       and user_id = '11111111-1111-1111-1111-111111111111' $$,
  '23514',
  null,
  'Un club nunca se queda sin owner'
);

-- Beto, otro usuario ------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

-- 7. Beto no ve el club pendiente de Ana
select is(
  (select count(*)::int from public.organizations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'Un club pendiente no es visible para otros usuarios'
);

-- Beto intenta editar el club de Ana: RLS hace que no afecte a ninguna fila
-- (se comprueba en la prueba 13, ya como administración).
update public.organizations set name = 'Hackeado'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- 9. Beto no puede meterse como miembro del club de Ana
select throws_ok(
  $$ insert into public.organization_members (organization_id, user_id, role)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'owner') $$,
  '42501',
  null,
  'Nadie puede añadirse a un club ajeno'
);

-- 10. Beto no ve el perfil de Ana
select is(
  (select count(*)::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  0,
  'Un usuario no puede leer el perfil privado de otro'
);

-- 11. Beto no puede hacerse administrador
select throws_ok(
  $$ insert into public.platform_roles (user_id, role)
     values ('22222222-2222-2222-2222-222222222222', 'super_admin') $$,
  '42501',
  null,
  'Un usuario normal no puede darse permisos de administración'
);

-- 12. Beto no ve el registro de auditoría
select is(
  (select count(*)::int from public.audit_log),
  0,
  'El registro de auditoría es solo para la administración'
);

-- La administración verifica el club ------------------------------------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

-- 13. El nombre no cambió por el intento de Beto (comprobado como admin)
select is(
  (select name from public.organizations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  'Club Ana',
  'Un usuario ajeno no puede modificar un club'
);

update public.organizations set status = 'active'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- 14. La verificación queda auditada
select is(
  (select count(*)::int from public.audit_log
   where entity = 'organizations'
     and entity_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
     and actor_id = '33333333-3333-3333-3333-333333333333'),
  1,
  'La verificación de un club queda en el registro de auditoría'
);

-- Beto otra vez ------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

-- 15. Ahora el club activo es público
select is(
  (select count(*)::int from public.organizations where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  1,
  'Un club verificado es visible públicamente'
);

-- 16. Pero el equipo del club sigue siendo privado
select is(
  (select count(*)::int from public.organization_members
   where organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'El equipo de un club solo lo ven sus miembros'
);

select * from finish();
rollback;
