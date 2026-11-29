-- Comprueba que la estructura base existe y que todas las tablas públicas
-- tienen la seguridad por filas (RLS) activada.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

select has_table('public', 'sports', 'Existe la tabla de deportes');
select has_table('public', 'profiles', 'Existe la tabla de perfiles');
select has_table('public', 'organizations', 'Existe la tabla de organizaciones');
select has_table('public', 'organization_members', 'Existe la tabla de miembros');
select has_table('public', 'platform_roles', 'Existe la tabla de administradores');
select has_table('public', 'audit_log', 'Existe el registro de auditoría');

select is(
  (select count(*)::int
   from pg_tables
   where schemaname = 'public' and rowsecurity = false),
  0,
  'Todas las tablas públicas tienen RLS activado'
);

select is(
  (select name from public.sports where code = 'padel'),
  'Pádel',
  'El deporte pádel está cargado'
);

select * from finish();
rollback;
