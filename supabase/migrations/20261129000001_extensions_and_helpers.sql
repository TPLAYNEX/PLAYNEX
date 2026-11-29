-- PLAYNEX · 0001 · Extensiones y utilidades comunes

create extension if not exists citext with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- Esquema privado: funciones internas que la API pública no expone.
create schema if not exists private;
revoke all on schema private from public;
-- anon necesita usage porque las políticas RLS de lectura pública llaman a estas funciones.
-- El esquema no está expuesto en la API, así que nadie puede invocarlas directamente.
grant usage on schema private to anon, authenticated, service_role;

-- Mantiene updated_at al día en cualquier tabla que lo tenga.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
