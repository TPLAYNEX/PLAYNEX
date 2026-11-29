-- PLAYNEX · 0004 · Registro de auditoría de acciones sensibles

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_entity_idx on public.audit_log (entity, entity_id);
create index audit_log_created_at_idx on public.audit_log (created_at desc);

alter table public.audit_log enable row level security;

-- Solo lectura para la administración. Nadie escribe directamente:
-- las filas las crean los triggers de abajo.
create policy "audit_log: lectura de administración"
  on public.audit_log for select
  to authenticated
  using ((select private.is_platform_staff()));

create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_id text;
begin
  row_id := case
    when tg_op = 'DELETE' then to_jsonb(old) ->> tg_argv[0]
    else to_jsonb(new) ->> tg_argv[0]
  end;

  insert into public.audit_log (actor_id, action, entity, entity_id, old_data, new_data)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    row_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Cambios de estado de organizaciones (verificar / suspender).
create trigger audit_organizations_status
  after update of status on public.organizations
  for each row
  when (old.status is distinct from new.status)
  execute function private.audit_row_change('id');

-- Cualquier cambio en los equipos de las organizaciones.
create trigger audit_organization_members
  after insert or update or delete on public.organization_members
  for each row execute function private.audit_row_change('id');

-- Cualquier cambio en los administradores de la plataforma.
create trigger audit_platform_roles
  after insert or update or delete on public.platform_roles
  for each row execute function private.audit_row_change('user_id');
