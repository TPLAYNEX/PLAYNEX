-- GNOHUB · OpenAI como única IA.
--  1) Registro de cada llamada a OpenAI (tarea, modelo, tokens, coste, tiempo, estado) con lo que se
--     envió (instrucciones, texto, fotogramas, memoria) y lo que respondió, para el Debug Lab. Nunca
--     se guarda la clave. Solo lo lee el equipo; cada usuario solo puede registrar sus propias llamadas.
--  2) Consumo del mes (agregado, sin datos personales) para cortar al llegar al presupuesto.
--  3) Memoria para la IA en cada análisis: instrucciones permanentes del propietario (generales y de
--     Vision) y correcciones de entrenadores para ese golpe (sin datos personales).

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null default auth.uid(),
  analysis_id uuid references public.vision_analyses (id) on delete set null,
  task text not null check (task ~ '^[a-z_]{2,40}$'),
  provider text not null default 'openai' check (provider = 'openai'),
  model text not null check (char_length(model) <= 80),
  status text not null check (status in ('ok', 'error', 'budget')),
  error text check (char_length(error) <= 1000),
  input_tokens integer not null default 0,
  cached_tokens integer not null default 0,
  output_tokens integer not null default 0,
  reasoning_tokens integer not null default 0,
  images integer not null default 0,
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  latency_ms integer,
  request jsonb,
  response jsonb,
  created_at timestamptz not null default now()
);
create index ai_calls_created_idx on public.ai_calls (created_at desc);
create index ai_calls_analysis_idx on public.ai_calls (analysis_id);
alter table public.ai_calls enable row level security;
create policy "ai_calls: registra las suyas" on public.ai_calls for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "ai_calls: el equipo lo ve" on public.ai_calls for select to authenticated
  using ((select private.is_vision_staff()));
grant select, insert on public.ai_calls to authenticated;
grant select, insert, update, delete on public.ai_calls to service_role;

-- Consumo del mes en curso (UTC): solo el total, para el control de presupuesto
create or replace function public.ai_month_usage()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'cost_usd', coalesce(sum(cost_usd), 0),
    'calls', count(*),
    'month', to_char(date_trunc('month', now() at time zone 'utc'), 'YYYY-MM')
  )
  from public.ai_calls
  where created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
$$;
revoke execute on function public.ai_month_usage() from public, anon;
grant execute on function public.ai_month_usage() to authenticated, service_role;

-- Instrucciones permanentes de Vision (editables desde Administración → IA)
insert into public.ai_settings (key, value, updated_by)
values ('vision_instructions', to_jsonb(''::text), null)
on conflict (key) do nothing;

-- Memoria para analizar un golpe: instrucciones y correcciones de entrenadores (sin datos personales)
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
