-- Cifras públicas de la plataforma para la página de inicio.
-- Solo totales agregados (ningún dato personal), visibles también sin iniciar sesión.

create or replace function public.platform_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'clubs', (select count(*) from public.organizations where status = 'active'),
    'countries', (select count(distinct country_code) from public.organizations where status = 'active'),
    'courts', (select count(*) from public.courts c
                 join public.organizations o on o.id = c.organization_id
                where c.is_active and o.status = 'active'),
    'players', (select count(*) from public.profiles),
    'bookings', (select count(*) from public.bookings where status = 'confirmed'),
    'matches', (select count(*) from public.matches where status <> 'cancelled'),
    'tournaments', (select count(*) from public.tournaments where status in ('published', 'in_progress', 'finished')),
    'analyses', (select count(*) from public.vision_analyses),
    'strokes', (select count(*) from public.vision_stroke_guides where active)
  );
$$;
revoke execute on function public.platform_stats() from public;
grant execute on function public.platform_stats() to anon, authenticated;
