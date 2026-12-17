-- GNOHUB · PROMPT MAESTRO V2 (neutral) y Laboratorio de calibración (solo administración).
--  1) «vision_instructions_v2»: copia del PROMPT MAESTRO actual con el principio prioritario de
--     puntuación del propietario y sin «No regales puntuaciones». Solo la usa la evaluación V2
--     (administración y laboratorio). La V1 de los jugadores sigue con el PROMPT MAESTRO de siempre.
--  2) Historial reversible también para esta versión.
--  3) Laboratorio: pruebas (sin tocar evaluaciones históricas) y valoraciones de referencia de
--     entrenadores, separadas de lo que recibe el modelo. Presupuesto de la sesión: 2 USD.
create extension if not exists pgcrypto with schema extensions;

-- Los nombres de ajustes pueden llevar números (p. ej. «vision_instructions_v2»)
alter table public.ai_settings drop constraint ai_settings_key_check;
alter table public.ai_settings add constraint ai_settings_key_check check (key ~ '^[a-z][a-z0-9_]{1,59}$');

alter table public.ai_settings drop constraint ai_settings_instructions_size;
alter table public.ai_settings
  add constraint ai_settings_instructions_size check (
    key not in ('instructions', 'vision_instructions', 'vision_instructions_v2')
    or (jsonb_typeof(value) = 'string' and char_length(value #>> '{}') <= 60000)
  );

alter table public.ai_settings_history drop constraint ai_settings_history_key_check;
alter table public.ai_settings_history add constraint ai_settings_history_key_check check (key in ('instructions', 'vision_instructions', 'vision_instructions_v2'));

create or replace function private.ai_settings_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.key in ('instructions', 'vision_instructions', 'vision_instructions_v2') and old.value is distinct from new.value then
    insert into public.ai_settings_history (key, value, meta, saved_by)
    values (old.key, old.value, (select s.value from public.ai_settings s where s.key = old.key || '_meta'), auth.uid());
  end if;
  return new;
end;
$$;

-- 1) PROMPT MAESTRO V2 = principio prioritario + PROMPT MAESTRO actual sin «No regales puntuaciones»
do $$
declare
  principle text := E'PRINCIPIO PRIORITARIO DE PUNTUACIÓN (prevalece sobre cualquier otra instrucción):\n'
    || E'No aumentes ni disminuyas artificialmente las puntuaciones. Evalúa cada ejecución con independencia, objetividad y proporcionalidad, utilizando exclusivamente criterios técnicos y evidencias suficientes.\n'
    || E'La máxima exigencia debe aplicarse al rigor del análisis, no a la reducción de las puntuaciones.\n'
    || E'Toda la escala de 0 a 100 debe estar disponible. Si una ejecución merece 100 puntos, puede obtenerlos. Si merece 30 puntos, debe recibirlos.\n'
    || E'No es obligatorio encontrar errores en cada golpe.\n'
    || E'Una recomendación de optimización no implica necesariamente una deficiencia técnica.\n'
    || E'La incertidumbre o falta de visibilidad debe afectar a la confianza del análisis y no reducir artificialmente la puntuación.';
  base text := coalesce((select value #>> '{}' from public.ai_settings where key = 'vision_instructions'), '');
  v2 text;
begin
  v2 := regexp_replace(base, 'No regales (las |ninguna )?(puntuaciones|notas|puntos)[^.\n]*\.?', 'No aumentes ni disminuyas artificialmente las puntuaciones.', 'gi');
  v2 := principle || E'\n\n' || v2;
  insert into public.ai_settings (key, value, updated_by) values ('vision_instructions_v2', to_jsonb(v2), null)
  on conflict (key) do nothing;
  insert into public.ai_settings (key, value, updated_by) values (
    'vision_instructions_v2_meta',
    jsonb_build_object('version', 1, 'chars', char_length(v2), 'sha256', encode(extensions.digest(convert_to(v2, 'UTF8'), 'sha256'), 'hex'), 'saved_at', now()),
    null
  ) on conflict (key) do nothing;
end;
$$;

-- Memoria del análisis: también la versión V2 del PROMPT MAESTRO (la V1 no cambia)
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
    'vision_instructions_v2', (select value #>> '{}' from public.ai_settings where key = 'vision_instructions_v2'),
    'instructions_meta', (select value from public.ai_settings where key = 'instructions_meta'),
    'vision_instructions_meta', (select value from public.ai_settings where key = 'vision_instructions_meta'),
    'vision_instructions_v2_meta', (select value from public.ai_settings where key = 'vision_instructions_v2_meta'),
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

-- 3) Laboratorio de calibración
create table public.vision_lab_runs (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  kind text not null check (kind in ('eval', 'chat_analysis', 'chat_general')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 80),
  config jsonb not null,
  status text not null default 'running' check (status in ('running', 'finishing', 'completed', 'failed')),
  openai_response_id text,
  estimate_usd numeric(10, 6) not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  usage jsonb,
  latency_ms integer,
  result jsonb,
  answer text check (char_length(answer) <= 60000),
  error text check (char_length(error) <= 1000),
  created_by uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index vision_lab_runs_analysis_idx on public.vision_lab_runs (analysis_id, created_at desc);
alter table public.vision_lab_runs enable row level security;
create policy "vision_lab_runs: solo el equipo" on public.vision_lab_runs for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()) and created_by = (select auth.uid()));
grant select, insert, update on public.vision_lab_runs to authenticated;

create table public.vision_lab_references (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  coach_name text not null check (char_length(coach_name) between 1 and 120),
  scores jsonb not null,
  explanation text check (char_length(explanation) <= 4000),
  created_by uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
create index vision_lab_references_analysis_idx on public.vision_lab_references (analysis_id);
alter table public.vision_lab_references enable row level security;
create policy "vision_lab_references: solo el equipo" on public.vision_lab_references for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()) and created_by = (select auth.uid()));
grant select, insert, update, delete on public.vision_lab_references to authenticated;

insert into public.ai_settings (key, value, updated_by)
values ('lab_budget', jsonb_build_object('limit_usd', 2, 'since', now()), null)
on conflict (key) do nothing;
