-- GNOHUB V2.0: chat de cada análisis, correcciones de entrenadores gestionables, evaluación v2 en
-- pruebas administrativas, escala cualitativa configurable y avisos de consumo. Nada se borra.

-- 1) Chat «Pregunta sobre tu golpe»: la conversación puede ir ligada a un análisis propio
alter table public.ai_conversations add column analysis_id uuid references public.vision_analyses (id) on delete cascade;
create index ai_conversations_analysis_idx on public.ai_conversations (analysis_id) where analysis_id is not null;

create or replace function private.ai_conversations_analysis_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.analysis_id is not null and not exists (
    select 1 from public.vision_analyses a where a.id = new.analysis_id and a.user_id = new.user_id
  ) then
    raise exception 'owner_mismatch' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger ai_conversations_analysis_owner before insert or update of analysis_id on public.ai_conversations
  for each row execute function private.ai_conversations_analysis_owner();

-- 2) Correcciones de entrenadores: se pueden desactivar sin borrarlas; el equipo las gestiona una a una
alter table public.vision_diagnosis_reviews add column active boolean not null default true;
create policy "vision_diagnosis_reviews: el equipo gestiona" on public.vision_diagnosis_reviews for update to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
create policy "vision_diagnosis_reviews: el equipo borra" on public.vision_diagnosis_reviews for delete to authenticated
  using ((select private.is_vision_staff()));
grant delete on public.vision_diagnosis_reviews to authenticated;

-- 3) Ajustes (editables en Administración → IA)
insert into public.ai_settings (key, value, updated_by) values
  -- Evaluación v2 (trazable) SOLO para administración hasta validarla con vídeos reales
  ('vision_eval', '{"players": "v1", "staff": "v2"}'::jsonb, null),
  ('vision_score_bands', '[{"min":95,"label":"Excelencia técnica internacional"},{"min":90,"label":"Referencia profesional de élite"},{"min":85,"label":"Ejecución profesional"},{"min":80,"label":"Alta competición"},{"min":75,"label":"Competición avanzada"},{"min":70,"label":"Avanzado"},{"min":60,"label":"Intermedio alto"},{"min":50,"label":"Intermedio"},{"min":40,"label":"Iniciación avanzada"},{"min":30,"label":"Principiante"},{"min":20,"label":"Principiante con deficiencias importantes"},{"min":0,"label":"Técnica por desarrollar"}]'::jsonb, null),
  ('ai_budget_alerts', '[50, 80, 100]'::jsonb, null),
  ('ai_limits', '{"chat_daily": 40, "analysis_chat_daily": 30}'::jsonb, null)
on conflict (key) do nothing;

-- Ajustes públicos de la IA que necesita cualquier jugador (sin nada sensible)
create or replace function public.ai_public_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'vision_eval', coalesce((select value from public.ai_settings where key = 'vision_eval'), '{"players":"v1","staff":"v2"}'::jsonb),
    'vision_score_bands', (select value from public.ai_settings where key = 'vision_score_bands'),
    'ai_limits', coalesce((select value from public.ai_settings where key = 'ai_limits'), '{}'::jsonb)
  );
$$;
revoke execute on function public.ai_public_settings() from public, anon;
grant execute on function public.ai_public_settings() to authenticated, service_role;

-- 4) Memoria del análisis: solo las correcciones ACTIVAS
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
        where v.stroke = p_stroke and r.verdict in ('modify', 'reject') and r.active
        order by r.created_at desc
        limit 20
      ) c
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.vision_ai_memory(text) from public, anon;
grant execute on function public.vision_ai_memory(text) to authenticated, service_role;
