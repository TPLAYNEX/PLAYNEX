-- PLAYNEX · 0002 · Deportes, perfiles y consentimientos

-- Deportes ------------------------------------------------------------------
create table public.sports (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]{2,32}$'),
  name text not null,
  players_per_side smallint not null check (players_per_side between 1 and 11),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.sports is 'Deportes disponibles. En la primera etapa solo pádel.';

alter table public.sports enable row level security;

create policy "sports: lectura pública"
  on public.sports for select
  to anon, authenticated
  using (true);

-- Perfiles ------------------------------------------------------------------
create type public.dominant_hand as enum ('right', 'left');
create type public.court_side as enum ('right', 'left', 'both');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text check (char_length(first_name) <= 80),
  last_name text check (char_length(last_name) <= 120),
  display_name text check (char_length(display_name) between 2 and 40),
  avatar_url text,
  country_code char(2) check (country_code ~ '^[A-Z]{2}$'),
  locale text not null default 'es' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  time_zone text not null default 'Europe/Madrid',
  birth_date date check (birth_date > date '1900-01-01'),
  dominant_hand public.dominant_hand,
  preferred_side public.court_side,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Datos de cada usuario. Fase 1: solo los ve su dueño y la administración.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Crea el perfil automáticamente al registrarse un usuario.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, first_name, last_name, display_name, locale)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'first_name', ''),
    nullif(new.raw_user_meta_data ->> 'last_name', ''),
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'es')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;

-- Las políticas de lectura/escritura de perfiles se completan en 0003,
-- cuando existe la función de administrador de plataforma.

-- Consentimientos (registro legal RGPD) ------------------------------------
create type public.consent_kind as enum ('terms', 'privacy', 'marketing', 'guardian');

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.consent_kind not null,
  version text not null,
  granted boolean not null default true,
  created_at timestamptz not null default now()
);

create index consents_user_id_idx on public.consents (user_id);

alter table public.consents enable row level security;

create policy "consents: el usuario ve los suyos"
  on public.consents for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "consents: el usuario registra los suyos"
  on public.consents for insert
  to authenticated
  with check (user_id = (select auth.uid()));
