-- Contexto para el chat de IA cuando responde Claude (API de Anthropic) desde la web.
-- Devuelve las instrucciones del propietario y los conocimientos aprobados (propios y externos
-- aprobados) relacionados con la pregunta. Solo para usuarios con sesión; las tablas siguen
-- cerradas: esta función solo expone lo aprobado y recortado.
create or replace function public.ai_chat_context(p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := left(coalesce(trim(p_q), ''), 500);
  v_instructions text;
  v_items jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select s.value #>> '{}' into v_instructions from public.ai_settings s where s.key = 'instructions';

  if char_length(v_q) >= 2 then
    select coalesce(jsonb_agg(x order by x.rank desc), '[]'::jsonb) into v_items
    from (
      select k.title, left(k.body, 4000) as body, k.source, k.origin_url,
             ts_rank(to_tsvector('spanish', k.title || ' ' || k.body), websearch_to_tsquery('spanish', v_q)) as rank
      from public.ai_knowledge k
      where k.status = 'approved'
        and k.source in ('own', 'external')
        and to_tsvector('spanish', k.title || ' ' || k.body) @@ websearch_to_tsquery('spanish', v_q)
      order by rank desc
      limit 5
    ) x;
  end if;

  return jsonb_build_object('instructions', coalesce(v_instructions, ''), 'knowledge', coalesce(v_items, '[]'::jsonb));
end;
$$;

revoke all on function public.ai_chat_context(text) from public, anon;
grant execute on function public.ai_chat_context(text) to authenticated;
