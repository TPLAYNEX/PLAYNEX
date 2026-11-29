-- PLAYNEX · 0005 · Registro completo y nivel de jugador

-- Registro: el formulario envía fecha de nacimiento y consentimientos en los
-- metadatos del usuario. Se guardan en el perfil y en el registro legal.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  birth text := nullif(meta ->> 'birth_date', '');
begin
  insert into public.profiles (id, first_name, last_name, display_name, locale, birth_date)
  values (
    new.id,
    nullif(meta ->> 'first_name', ''),
    nullif(meta ->> 'last_name', ''),
    nullif(meta ->> 'display_name', ''),
    coalesce(nullif(meta ->> 'locale', ''), 'es'),
    case when birth ~ '^\d{4}-\d{2}-\d{2}$' then birth::date end
  );

  insert into public.consents (user_id, kind, version)
  select new.id, k::public.consent_kind, coalesce(nullif(meta ->> 'consents_version', ''), 'v1')
  from jsonb_array_elements_text(
    case when jsonb_typeof(meta -> 'consents') = 'array' then meta -> 'consents' else '[]'::jsonb end
  ) as k
  where k in ('terms', 'privacy', 'marketing', 'guardian');

  return new;
end;
$$;

-- Nivel de juego por deporte --------------------------------------------
create type public.level_source as enum ('self_assessment', 'club', 'computed');

create table public.player_sport_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  sport_id uuid not null references public.sports (id),
  level numeric(3, 2) not null check (level between 0 and 7),
  level_source public.level_source not null default 'self_assessment',
  reliability smallint not null default 0 check (reliability between 0 and 100),
  matches_played integer not null default 0 check (matches_played >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, sport_id)
);

comment on table public.player_sport_profiles is
  'Nivel 0–7 de cada jugador en cada deporte. Al principio lo fija un cuestionario; después lo ajustan los partidos.';

create trigger player_sport_profiles_set_updated_at
  before update on public.player_sport_profiles
  for each row execute function private.set_updated_at();

-- Un jugador solo puede autoevaluarse mientras no tenga partidos: después,
-- el nivel lo calculan los resultados (fase 6) o lo valida un club.
create or replace function private.player_level_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or private.is_platform_staff() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.level_source := 'self_assessment';
    new.reliability := 0;
    new.matches_played := 0;
    return new;
  end if;

  if old.level_source <> 'self_assessment' or old.matches_played > 0 then
    raise exception 'El nivel ya no se puede autoevaluar: lo determinan tus partidos'
      using errcode = '42501';
  end if;

  new.level_source := 'self_assessment';
  new.reliability := old.reliability;
  new.matches_played := old.matches_played;
  new.user_id := old.user_id;
  new.sport_id := old.sport_id;
  return new;
end;
$$;

create trigger player_level_guard
  before insert or update on public.player_sport_profiles
  for each row execute function private.player_level_guard();

alter table public.player_sport_profiles enable row level security;

create policy "player levels: el jugador ve el suyo; la plataforma, todos"
  on public.player_sport_profiles for select
  to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_staff()));

create policy "player levels: el jugador crea el suyo"
  on public.player_sport_profiles for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "player levels: el jugador edita el suyo"
  on public.player_sport_profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
