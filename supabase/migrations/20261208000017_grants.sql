-- Permisos de tablas y funciones para los roles de la API (anon, authenticated, service_role).
--
-- Por qué: los proyectos nuevos de Supabase ya no dan permisos automáticos a la API sobre
-- las tablas y funciones que crean las migraciones (en local sí). En producción eso hacía
-- fallar cualquier escritura directa (p. ej. guardar el perfil: "permission denied for
-- table profiles"). Aquí se dan explícitamente los mismos permisos que en local; la
-- seguridad real la siguen poniendo las políticas RLS de cada tabla.

-- 1) Tablas y secuencias del esquema public ------------------------------------------
grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- Se mantienen las restricciones deliberadas de migraciones anteriores (solo vía RPC).
revoke insert, update, delete on public.matches, public.match_players, public.match_results, public.level_history
  from anon, authenticated;
revoke insert, update, delete on public.tournament_teams, public.tournament_matches from anon, authenticated;
revoke insert, update, delete on public.payments from anon, authenticated;

-- 2) Funciones (public y private) ------------------------------------------------------
-- Solo las que nunca recibieron permisos explícitos; las que se restringieron a propósito
-- (funciones internas y de trigger) se dejan cerradas.
do $$
declare
  fn record;
  closed text[] := array[
    'private.americano_score_check', 'private.organizations_guard_payments', 'private.vision_same_owner',
    'private.advance_tournament_winner', 'private.tournament_category_org',
    'private.player_name', 'private.match_winner', 'private.apply_match_levels', 'private.player_level',
    'private.match_json', 'private.cancel_match_on_booking_cancel',
    'private.profiles_guard_suspension', 'private.block_suspended_actor', 'private.reports_rate_limit',
    'private.assert_platform_staff'
  ];
begin
  for fn in
    select p.oid::regprocedure as sig, n.nspname || '.' || p.proname as name, p.proacl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
  loop
    continue when fn.name = any (closed);
    continue when fn.proacl is not null and exists (
      select 1 from aclexplode(fn.proacl) a
      where a.grantee in ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
    );
    execute format('grant execute on function %s to anon, authenticated, service_role', fn.sig);
  end loop;
end;
$$;

-- 3) Lo que creen las próximas migraciones tendrá los mismos permisos que en local ----
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to anon, authenticated, service_role;
