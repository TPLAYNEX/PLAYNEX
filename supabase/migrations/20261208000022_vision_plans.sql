-- PLAYNEX Vision · planes y posición biomecánica para entrenadores
-- 1) Planes de jugador: gratuito (3 golpes analizados) y Pro (ilimitado). Entrenadores, clubes y el
--    equipo PLAYNEX, ilimitado. El contador no baja al borrar un análisis. El cobro de Pro no está
--    activado: de momento el plan lo asigna el equipo PLAYNEX.
-- 2) La posición biomecánica es de las cuentas de entrenador/club (y de sus alumnos vinculados).
--    Cada entrenador decide si cuenta o no en la nota del golpe.

insert into public.platform_settings (key, value) values ('vision_limits', '{"free_strokes": 3}')
on conflict (key) do nothing;

create table public.vision_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  analyses_used integer not null default 0 check (analyses_used >= 0),
  updated_at timestamptz not null default now()
);
alter table public.vision_accounts enable row level security;
create policy "vision_accounts: la propia o soporte" on public.vision_accounts for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_vision_staff()));
grant select on public.vision_accounts to authenticated;
grant select, insert, update, delete on public.vision_accounts to service_role;

-- Los análisis ya hechos cuentan
insert into public.vision_accounts (user_id, analyses_used)
select user_id, count(*) from public.vision_videos where take_primary group by user_id
on conflict (user_id) do nothing;

create or replace function private.vision_unlimited(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_coach(p_user_id)
    or exists (select 1 from public.vision_accounts where user_id = p_user_id and plan = 'pro');
$$;
revoke execute on function private.vision_unlimited(uuid) from public, anon;
grant execute on function private.vision_unlimited(uuid) to authenticated, service_role;

create or replace function private.vision_free_limit()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (value ->> 'free_strokes')::int from public.platform_settings where key = 'vision_limits'), 3);
$$;

-- Cada golpe analizado (toma principal) cuenta; en el plan gratuito, hasta el límite
create or replace function private.vision_count_analysis()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used integer;
begin
  if not new.take_primary then return new; end if;
  insert into public.vision_accounts (user_id) values (new.user_id) on conflict (user_id) do nothing;
  select analyses_used into v_used from public.vision_accounts where user_id = new.user_id for update;
  if not private.vision_unlimited(new.user_id) and v_used >= private.vision_free_limit() then
    raise exception 'vision_limit_reached' using errcode = 'P0001';
  end if;
  update public.vision_accounts set analyses_used = analyses_used + 1, updated_at = now() where user_id = new.user_id;
  return new;
end;
$$;
revoke execute on function private.vision_count_analysis() from public, anon, authenticated;
create trigger vision_videos_count_analysis before insert on public.vision_videos
  for each row execute function private.vision_count_analysis();

-- Estado del plan del usuario actual
create or replace function public.vision_my_account()
returns table (plan text, used integer, free_limit integer, unlimited boolean, coach boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(a.plan, 'free'), coalesce(a.analyses_used, 0), private.vision_free_limit(),
    private.vision_unlimited((select auth.uid())), private.can_coach((select auth.uid()))
  from (select (select auth.uid()) as uid) u
  left join public.vision_accounts a on a.user_id = u.uid;
$$;
revoke execute on function public.vision_my_account() from public, anon;
grant execute on function public.vision_my_account() to authenticated;

-- El equipo PLAYNEX asigna el plan (mientras el cobro no esté activado)
create or replace function public.admin_set_vision_plan(p_email text, p_plan text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not private.is_platform_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plan not in ('free', 'pro') then raise exception 'invalid_plan' using errcode = 'P0001'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  insert into public.vision_accounts (user_id, plan) values (v_user, p_plan)
  on conflict (user_id) do update set plan = excluded.plan, updated_at = now();
end;
$$;
revoke execute on function public.admin_set_vision_plan(text, text) from public, anon;
grant execute on function public.admin_set_vision_plan(text, text) to authenticated;

-- 2) Ajustes del entrenador ---------------------------------------------------------------------
create table public.vision_coach_settings (
  coach_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  include_position boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.vision_coach_settings enable row level security;
create policy "vision_coach_settings: el entrenador" on public.vision_coach_settings for all to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()) and (select private.can_coach((select auth.uid()))));
grant select, insert, update on public.vision_coach_settings to authenticated, service_role;

-- ¿Se muestra la posición biomecánica a este jugador y cuenta en la nota del golpe?
-- Sí si el jugador es entrenador/club (con sus ajustes) o alumno vinculado de uno (con los de su entrenador).
create or replace function public.vision_position_settings(p_player_id uuid)
returns table (enabled boolean, include_in_score boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with allowed as (
    select p_player_id = (select auth.uid()) or private.is_vision_staff()
      or exists (select 1 from public.vision_coach_links where player_id = p_player_id and coach_id = (select auth.uid()) and status = 'active') as ok
  ), source as (
    select p_player_id as coach_id, 0 as pri where private.can_coach(p_player_id)
    union all
    select l.coach_id, 1 from public.vision_coach_links l where l.player_id = p_player_id and l.status = 'active'
  ), chosen as (
    select s.coach_id from source s order by s.pri limit 1
  )
  select (select ok from allowed) and exists (select 1 from chosen),
    coalesce((select c.include_position from public.vision_coach_settings c join chosen on chosen.coach_id = c.coach_id), true)
      and (select ok from allowed) and exists (select 1 from chosen);
$$;
revoke execute on function public.vision_position_settings(uuid) from public, anon;
grant execute on function public.vision_position_settings(uuid) to authenticated;
