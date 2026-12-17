-- GNOHUB · evaluación con OpenAI EN SEGUNDO PLANO.
-- Cada análisis tiene UN trabajo (clave = analysis_id: imposible duplicarlo) con estado persistente:
--   queued → running (OpenAI trabajando; guardamos el id de su respuesta) → finishing (uno solo
--   lo termina) → completed | failed. El jugador puede irse y volver: el resultado no se pierde.
-- perf guarda los tiempos de cada fase para el Debug Lab (sin datos personales).

create table public.vision_ai_jobs (
  analysis_id uuid primary key references public.vision_analyses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  status text not null default 'queued' check (status in ('queued', 'running', 'finishing', 'completed', 'failed')),
  stage text check (char_length(stage) <= 40),
  openai_response_id text check (char_length(openai_response_id) <= 120),
  attempts integer not null default 0 check (attempts between 0 and 10),
  error_code text check (char_length(error_code) <= 60),
  error_message text check (char_length(error_message) <= 1000),
  payload jsonb,
  perf jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index vision_ai_jobs_user_idx on public.vision_ai_jobs (user_id, created_at desc);
alter table public.vision_ai_jobs enable row level security;

create policy "vision_ai_jobs: el propio jugador o soporte" on public.vision_ai_jobs for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_vision_staff()));
create policy "vision_ai_jobs: el propio jugador crea" on public.vision_ai_jobs for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "vision_ai_jobs: el propio jugador actualiza" on public.vision_ai_jobs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.vision_ai_jobs to authenticated;

-- El trabajo es del mismo jugador que el análisis
create or replace function private.vision_ai_jobs_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.vision_analyses a where a.id = new.analysis_id and a.user_id = new.user_id) then
    raise exception 'owner_mismatch' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger vision_ai_jobs_owner before insert or update on public.vision_ai_jobs
  for each row execute function private.vision_ai_jobs_owner();

-- El informe del análisis (kind «complement») se puede rehacer: su dueño puede borrarlo para
-- escribirlo de nuevo con la evaluación de OpenAI (la evaluación «visual» no se puede borrar)
create policy "ai analysis reviews: el dueño rehace el informe" on public.ai_analysis_reviews for delete to authenticated
  using (kind = 'complement' and exists (select 1 from public.vision_analyses a where a.id = analysis_id and a.user_id = (select auth.uid())));
grant delete on public.ai_analysis_reviews to authenticated;
