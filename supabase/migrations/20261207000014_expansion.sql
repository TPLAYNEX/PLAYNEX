-- PLAYNEX · 0014 · Expansión (fase 10): deportes preparados y desactivados
--
-- Todas las entidades deportivas ya llevan sport_id. Aquí se dan de alta
-- otros deportes de raqueta DESACTIVADOS: se activan cuando el producto
-- esté listo para ellos (docs/EXPANSION.md).

insert into public.sports (code, name, players_per_side, is_active) values
  ('tennis', 'Tenis', 2, false),
  ('pickleball', 'Pickleball', 2, false)
on conflict (code) do nothing;

-- Deportes activos (para formularios y filtros de la web)
create or replace function public.list_active_sports()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'players_per_side', players_per_side) order by created_at), '[]'::jsonb)
  from public.sports where is_active;
$$;

grant execute on function public.list_active_sports() to anon, authenticated;
