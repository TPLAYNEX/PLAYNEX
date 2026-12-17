-- GNOHUB · instrucciones permanentes sin recortes.
-- Antes: la web recortaba al guardar a 8.000 caracteres y al enviar a OpenAI a 6.000.
-- Ahora: hasta 60.000 caracteres. Si se supera, la base de datos RECHAZA el guardado (nunca recorta).
-- Cada texto lleva su versión y su huella SHA-256 (claves *_meta) para comprobar la integridad.

alter table public.ai_settings
  add constraint ai_settings_instructions_size check (
    key not in ('instructions', 'vision_instructions')
    or (jsonb_typeof(value) = 'string' and char_length(value #>> '{}') <= 60000)
  );

-- Memoria para analizar un golpe: ahora también devuelve la versión y la huella de las instrucciones
create or replace function public.vision_ai_memory(p_stroke text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'instructions', coalesce((select value #>> '{}' from public.ai_settings where key = 'instructions'), ''),
    'vision_instructions', coalesce((select value #>> '{}' from public.ai_settings where key = 'vision_instructions'), ''),
    'instructions_meta', (select value from public.ai_settings where key = 'instructions_meta'),
    'vision_instructions_meta', (select value from public.ai_settings where key = 'vision_instructions_meta'),
    'corrections', coalesce((
      select jsonb_agg(c order by c.created_at desc)
      from (
        select r.item_label, r.verdict, r.modified_text, r.comment, r.created_at
        from public.vision_diagnosis_reviews r
        join public.vision_analyses a on a.id = r.analysis_id
        join public.vision_videos v on v.id = a.video_id
        where v.stroke = p_stroke and r.verdict in ('modify', 'reject')
        order by r.created_at desc
        limit 20
      ) c
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.vision_ai_memory(text) from public, anon;
grant execute on function public.vision_ai_memory(text) to authenticated, service_role;
