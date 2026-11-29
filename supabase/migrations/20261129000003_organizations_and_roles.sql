-- PLAYNEX · 0003 · Organizaciones (clubes y organizadores), miembros y roles

create type public.organization_type as enum ('club', 'organizer', 'federation');
create type public.organization_status as enum ('pending', 'active', 'suspended');
create type public.member_role as enum ('owner', 'manager', 'staff', 'coach', 'referee');
create type public.platform_role as enum ('super_admin', 'support', 'finance');

-- Roles de plataforma ------------------------------------------------------
create table public.platform_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.platform_role not null,
  granted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.platform_roles is
  'Administradores de PLAYNEX. El primer super_admin se crea a mano (ver docs/SETUP.md).';

-- Funciones de permisos (security definer: evitan recursión en RLS) -------
create or replace function private.is_platform_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_roles
    where user_id = (select auth.uid())
  );
$$;

create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_roles
    where user_id = (select auth.uid()) and role = 'super_admin'
  );
$$;

alter table public.platform_roles enable row level security;

create policy "platform_roles: lectura propia o de administración"
  on public.platform_roles for select
  to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_staff()));

create policy "platform_roles: solo super_admin crea"
  on public.platform_roles for insert
  to authenticated
  with check ((select private.is_super_admin()));

create policy "platform_roles: solo super_admin modifica"
  on public.platform_roles for update
  to authenticated
  using ((select private.is_super_admin()))
  with check ((select private.is_super_admin()));

create policy "platform_roles: solo super_admin elimina"
  on public.platform_roles for delete
  to authenticated
  using ((select private.is_super_admin()));

-- Perfiles: políticas definitivas de la fase 1 ----------------------------
create policy "profiles: lectura propia o de administración"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()) or (select private.is_platform_staff()));

create policy "profiles: el usuario edita el suyo"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Organizaciones -----------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  type public.organization_type not null default 'club',
  status public.organization_status not null default 'pending',
  name text not null check (char_length(name) between 2 and 120),
  slug extensions.citext not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  country_code char(2) not null check (country_code ~ '^[A-Z]{2}$'),
  time_zone text not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  locale text not null default 'es',
  legal_name text,
  tax_id text,
  email extensions.citext,
  phone text,
  website text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.organizations is
  'Clubes, organizadores y federaciones. Nacen en estado pending hasta que la plataforma los verifica.';

create index organizations_status_idx on public.organizations (status);

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function private.set_updated_at();

-- Miembros -----------------------------------------------------------------
create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index organization_members_user_id_idx on public.organization_members (user_id);

create or replace function private.has_org_role(
  org_id uuid,
  allowed public.member_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org_id
      and m.user_id = (select auth.uid())
      and m.role = any (allowed)
  );
$$;

create or replace function private.is_org_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org_id
      and m.user_id = (select auth.uid())
  );
$$;

-- Reglas de negocio de organizaciones -------------------------------------

-- Al crear: siempre pending y creada por quien la crea (salvo plataforma).
create or replace function private.organizations_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_staff() then
    new.status := 'pending';
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger organizations_before_insert
  before insert on public.organizations
  for each row execute function private.organizations_before_insert();

-- Quien crea la organización pasa a ser su owner.
create or replace function private.organizations_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.organization_members (organization_id, user_id, role)
    values (new.id, new.created_by, 'owner')
    on conflict (organization_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger organizations_after_insert
  after insert on public.organizations
  for each row execute function private.organizations_after_insert();

-- Solo la plataforma cambia el estado (verificar, suspender).
create or replace function private.organizations_guard_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     and auth.uid() is not null
     and not private.is_platform_staff() then
    raise exception 'Solo la administración de PLAYNEX puede cambiar el estado de una organización'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger organizations_guard_status
  before update on public.organizations
  for each row execute function private.organizations_guard_status();

-- Una organización nunca se queda sin owner.
create or replace function private.members_keep_one_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.organizations o where o.id = old.organization_id)
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = old.organization_id
         and m.role = 'owner'
         and m.id <> old.id
     ) then
    raise exception 'La organización debe tener al menos un owner'
      using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger members_keep_one_owner
  before update or delete on public.organization_members
  for each row execute function private.members_keep_one_owner();

-- RLS: organizaciones ------------------------------------------------------
alter table public.organizations enable row level security;

create policy "organizations: activas públicas; resto solo miembros o plataforma"
  on public.organizations for select
  to anon, authenticated
  using (
    status = 'active'
    -- created_by permite devolver la fila recién creada (INSERT ... RETURNING)
    -- antes de que el trigger AFTER añada al creador como owner.
    or created_by = (select auth.uid())
    or (select private.is_org_member(id))
    or (select private.is_platform_staff())
  );

create policy "organizations: cualquier usuario registrado puede dar de alta una"
  on public.organizations for insert
  to authenticated
  with check (true);

create policy "organizations: owner, manager o plataforma editan"
  on public.organizations for update
  to authenticated
  using (
    (select private.has_org_role(id, array['owner', 'manager']::public.member_role[]))
    or (select private.is_platform_staff())
  )
  with check (
    (select private.has_org_role(id, array['owner', 'manager']::public.member_role[]))
    or (select private.is_platform_staff())
  );

create policy "organizations: solo super_admin elimina"
  on public.organizations for delete
  to authenticated
  using ((select private.is_super_admin()));

-- RLS: miembros ------------------------------------------------------------
alter table public.organization_members enable row level security;

create policy "members: ven el equipo los miembros y la plataforma"
  on public.organization_members for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_org_member(organization_id))
    or (select private.is_platform_staff())
  );

create policy "members: owner o plataforma añaden"
  on public.organization_members for insert
  to authenticated
  with check (
    (select private.has_org_role(organization_id, array['owner']::public.member_role[]))
    or (select private.is_platform_staff())
  );

create policy "members: owner o plataforma cambian roles"
  on public.organization_members for update
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner']::public.member_role[]))
    or (select private.is_platform_staff())
  )
  with check (
    (select private.has_org_role(organization_id, array['owner']::public.member_role[]))
    or (select private.is_platform_staff())
  );

create policy "members: owner, el propio miembro o plataforma eliminan"
  on public.organization_members for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_org_role(organization_id, array['owner']::public.member_role[]))
    or (select private.is_platform_staff())
  );
