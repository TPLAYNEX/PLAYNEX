-- PLAYNEX · 0012 · Panel de administración completo (fase 9)
--
-- · Incidencias: cualquier usuario reporta un jugador, club, partido, torneo
--   o americano; la administración las revisa y resuelve.
-- · Suspensión de cuentas: una cuenta suspendida no puede reservar, abrir ni
--   unirse a partidos, inscribirse en torneos ni organizar americanos.
-- · Herramientas de soporte: buscar usuarios, ajustar nivel, roles de
--   plataforma (solo super_admin) y métricas generales.

-- Suspensión ---------------------------------------------------------------------------
alter table public.profiles
  add column suspended_at timestamptz,
  add column suspended_reason text check (char_length(suspended_reason) <= 500);

-- El propio usuario no puede quitarse la suspensión editando su perfil
create or replace function private.profiles_guard_suspension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.suspended_at is distinct from old.suspended_at or new.suspended_reason is distinct from old.suspended_reason)
     and auth.uid() is not null and not private.is_platform_staff() then
    new.suspended_at := old.suspended_at;
    new.suspended_reason := old.suspended_reason;
  end if;
  return new;
end;
$$;

create trigger profiles_guard_suspension
  before update on public.profiles
  for each row execute function private.profiles_guard_suspension();

create or replace function private.is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select suspended_at is not null from public.profiles where id = p_user_id), false);
$$;

-- Bloquea acciones nuevas de una cuenta suspendida (la administración sí puede actuar)
create or replace function private.block_suspended_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and private.is_suspended(auth.uid()) and not private.is_platform_staff() then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger bookings_block_suspended before insert on public.bookings
  for each row execute function private.block_suspended_actor();
create trigger matches_block_suspended before insert on public.matches
  for each row execute function private.block_suspended_actor();
create trigger match_players_block_suspended before insert on public.match_players
  for each row execute function private.block_suspended_actor();
create trigger tournament_teams_block_suspended before insert on public.tournament_teams
  for each row execute function private.block_suspended_actor();
create trigger americanos_block_suspended before insert on public.americanos
  for each row execute function private.block_suspended_actor();
create trigger americano_players_block_suspended before insert on public.americano_players
  for each row execute function private.block_suspended_actor();
create trigger organizations_block_suspended before insert on public.organizations
  for each row execute function private.block_suspended_actor();

-- Incidencias ----------------------------------------------------------------------------
create type public.report_kind as enum ('player', 'club', 'match', 'tournament', 'americano', 'other');
create type public.report_status as enum ('open', 'resolved', 'dismissed');

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  kind public.report_kind not null,
  target_id uuid,
  message text not null check (char_length(message) between 10 and 2000),
  status public.report_status not null default 'open',
  resolution_note text check (char_length(resolution_note) <= 2000),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index reports_status_idx on public.reports (status, created_at desc);

alter table public.reports enable row level security;

create policy "reports: cada usuario crea las suyas"
  on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open' and resolved_by is null);
create policy "reports: las suyas o la administración"
  on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_platform_staff()));
create policy "reports: la administración las gestiona"
  on public.reports for update to authenticated
  using ((select private.is_platform_staff())) with check ((select private.is_platform_staff()));

create trigger reports_audit
  after update on public.reports
  for each row execute function private.audit_row_change('id');

-- Máximo 10 incidencias por usuario y día (evita abusos)
create or replace function private.reports_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_reports';
  end if;
  return new;
end;
$$;

create trigger reports_rate_limit before insert on public.reports
  for each row execute function private.reports_rate_limit();

-- Herramientas de administración ------------------------------------------------------------
create or replace function private.assert_platform_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- Buscar usuarios por nombre o email
create or replace function public.admin_list_users(p_query text default '', p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  q text := '%' || lower(trim(coalesce(p_query, ''))) || '%';
  v jsonb;
begin
  perform private.assert_platform_staff();
  select coalesce(jsonb_agg(x order by (x ->> 'created_at') desc), '[]'::jsonb) into v
  from (
    select jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'name', private.player_name(u.id),
      'created_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at,
      'level', psp.level,
      'level_source', psp.level_source,
      'matches_played', coalesce(psp.matches_played, 0),
      'platform_role', pr.role,
      'suspended_at', p.suspended_at,
      'suspended_reason', p.suspended_reason,
      'clubs', (select count(*) from public.organization_members m where m.user_id = u.id),
      'bookings', (select count(*) from public.bookings b where b.created_by = u.id and b.status = 'confirmed')
    ) as x
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.platform_roles pr on pr.user_id = u.id
    left join public.player_sport_profiles psp
      on psp.user_id = u.id and psp.sport_id = (select id from public.sports where code = 'padel')
    where q = '%%'
       or lower(u.email) like q
       or lower(coalesce(p.display_name, '')) like q
       or lower(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) like q
    order by u.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) s;
  return v;
end;
$$;

create or replace function public.admin_set_suspension(p_user_id uuid, p_suspend boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_platform_staff();
  if p_user_id = auth.uid() then
    raise exception 'not_yourself';
  end if;
  if exists (select 1 from public.platform_roles where user_id = p_user_id) and not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.profiles
  set suspended_at = case when p_suspend then now() end,
      suspended_reason = case when p_suspend then nullif(trim(coalesce(p_reason, '')), '') end
  where id = p_user_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, new_data)
  values (auth.uid(), case when p_suspend then 'suspend' else 'unsuspend' end, 'profiles', p_user_id::text,
          jsonb_build_object('reason', p_reason));
end;
$$;

-- Ajuste manual de nivel (p. ej. jugador profesional o error del cuestionario)
create or replace function public.admin_set_level(p_user_id uuid, p_level numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sport uuid := (select id from public.sports where code = 'padel');
  v_old numeric;
begin
  perform private.assert_platform_staff();
  if p_level is null or p_level < 0 or p_level > 7 then
    raise exception 'invalid_level';
  end if;
  select level into v_old from public.player_sport_profiles where user_id = p_user_id and sport_id = v_sport;
  if v_old is null then
    insert into public.player_sport_profiles (user_id, sport_id, level, level_source)
    values (p_user_id, v_sport, round(p_level, 2), 'club');
  else
    update public.player_sport_profiles set level = round(p_level, 2), level_source = 'club'
    where user_id = p_user_id and sport_id = v_sport;
    insert into public.level_history (user_id, sport_id, level_before, level_after)
    values (p_user_id, v_sport, v_old, round(p_level, 2));
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, old_data, new_data)
  values (auth.uid(), 'set_level', 'player_sport_profiles', p_user_id::text,
          jsonb_build_object('level', v_old), jsonb_build_object('level', round(p_level, 2)));
end;
$$;

-- Roles de plataforma: solo super_admin; nunca dejar la plataforma sin super_admin
create or replace function public.admin_set_platform_role(p_user_id uuid, p_role public.platform_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role is distinct from 'super_admin'
     and exists (select 1 from public.platform_roles where user_id = p_user_id and role = 'super_admin')
     and (select count(*) from public.platform_roles where role = 'super_admin') <= 1 then
    raise exception 'last_super_admin';
  end if;
  if p_role is null then
    delete from public.platform_roles where user_id = p_user_id;
  else
    insert into public.platform_roles (user_id, role, granted_by) values (p_user_id, p_role, auth.uid())
    on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by;
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, new_data)
  values (auth.uid(), 'set_platform_role', 'platform_roles', p_user_id::text, jsonb_build_object('role', p_role));
end;
$$;

-- Métricas generales de la plataforma
create or replace function public.admin_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.assert_platform_staff();
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'users_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'players_with_level', (select count(*) from public.player_sport_profiles),
    'suspended', (select count(*) from public.profiles where suspended_at is not null),
    'clubs_active', (select count(*) from public.organizations where status = 'active'),
    'clubs_pending', (select count(*) from public.organizations where status = 'pending'),
    'clubs_suspended', (select count(*) from public.organizations where status = 'suspended'),
    'courts', (select count(*) from public.courts where is_active),
    'bookings_30d', (select count(*) from public.bookings where kind = 'booking' and status = 'confirmed' and created_at > now() - interval '30 days'),
    'bookings_upcoming', (select count(*) from public.bookings where kind = 'booking' and status = 'confirmed' and starts_at > now()),
    'booking_value_30d', (select coalesce(sum(price_cents), 0) from public.bookings where kind = 'booking' and status = 'confirmed' and created_at > now() - interval '30 days'),
    'matches_open', (select count(*) from public.matches where status = 'open' and starts_at > now()),
    'matches_played_30d', (select count(*) from public.matches where status = 'played' and starts_at > now() - interval '30 days'),
    'tournaments_active', (select count(*) from public.tournaments where status in ('published', 'in_progress')),
    'americanos_30d', (select count(*) from public.americanos where created_at > now() - interval '30 days'),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'signups_by_day', coalesce((
      select jsonb_object_agg(d, n) from (
        select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as d, count(*) as n
        from auth.users where created_at > now() - interval '30 days' group by 1
      ) s
    ), '{}'::jsonb)
  ) into v;
  return v;
end;
$$;

-- Incidencias para la administración, con nombres
create or replace function public.admin_list_reports(p_status public.report_status default 'open')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.assert_platform_staff();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'target_id', r.target_id, 'message', r.message, 'status', r.status,
    'created_at', r.created_at, 'resolution_note', r.resolution_note, 'resolved_at', r.resolved_at,
    'reporter_id', r.reporter_id, 'reporter_name', private.player_name(r.reporter_id),
    'reporter_email', (select email from auth.users where id = r.reporter_id),
    'target_name', case r.kind
      when 'player' then private.player_name(r.target_id)
      when 'club' then (select name from public.organizations where id = r.target_id)
      when 'tournament' then (select name from public.tournaments where id = r.target_id)
      when 'americano' then (select name from public.americanos where id = r.target_id)
      else null end,
    'target_slug', case when r.kind = 'club' then (select slug::text from public.organizations where id = r.target_id) end
  ) order by r.created_at desc), '[]'::jsonb) into v
  from public.reports r
  where r.status = p_status;
  return v;
end;
$$;

create or replace function public.admin_resolve_report(p_report_id uuid, p_status public.report_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_platform_staff();
  update public.reports
  set status = p_status,
      resolution_note = nullif(trim(coalesce(p_note, '')), ''),
      resolved_by = case when p_status = 'open' then null else auth.uid() end,
      resolved_at = case when p_status = 'open' then null else now() end
  where id = p_report_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

-- Actividad reciente (registro de auditoría) con el nombre de quien actuó
create or replace function public.admin_activity(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.assert_platform_staff();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'at', a.created_at, 'action', a.action, 'entity', a.entity, 'entity_id', a.entity_id,
    'actor', case when a.actor_id is null then null else private.player_name(a.actor_id) end,
    'old_data', a.old_data, 'new_data', a.new_data
  ) order by a.created_at desc), '[]'::jsonb) into v
  from (select * from public.audit_log order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) a;
  return v;
end;
$$;

revoke execute on function
  public.admin_list_users(text, integer),
  public.admin_set_suspension(uuid, boolean, text),
  public.admin_set_level(uuid, numeric),
  public.admin_set_platform_role(uuid, public.platform_role),
  public.admin_metrics(),
  public.admin_list_reports(public.report_status),
  public.admin_resolve_report(uuid, public.report_status, text),
  public.admin_activity(integer)
from public, anon;

grant execute on function
  public.admin_list_users(text, integer),
  public.admin_set_suspension(uuid, boolean, text),
  public.admin_set_level(uuid, numeric),
  public.admin_set_platform_role(uuid, public.platform_role),
  public.admin_metrics(),
  public.admin_list_reports(public.report_status),
  public.admin_resolve_report(uuid, public.report_status, text),
  public.admin_activity(integer)
to authenticated;

revoke execute on function
  private.profiles_guard_suspension(), private.block_suspended_actor(), private.reports_rate_limit(),
  private.assert_platform_staff()
from public, anon, authenticated;
grant execute on function private.is_suspended(uuid) to authenticated;
