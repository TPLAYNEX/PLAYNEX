-- Buscador de la cabecera: jugadores por nombre o nombre de usuario.
-- Solo para usuarios con sesión, como mucho 10 resultados y con al menos 2 letras.
-- Devuelve lo mismo que ya es público en rankings y fichas: nombre y nombre de usuario.

create or replace function public.search_players(p_q text)
returns table (user_id uuid, name text, username text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, private.player_name(p.id), p.username
  from public.profiles p
  where (select auth.uid()) is not null
    and char_length(trim(coalesce(p_q, ''))) >= 2
    and (p.username ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '\_') || '%'
         or private.player_name(p.id) ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '\_') || '%')
  order by p.username
  limit 10;
$$;
revoke execute on function public.search_players(text) from public, anon;
grant execute on function public.search_players(text) to authenticated;
