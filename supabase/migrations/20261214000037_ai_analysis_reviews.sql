-- Comentario de la IA (Claude) sobre un análisis de Vision. Se guarda para no volver a pedirlo
-- (y pagarlo) cada vez que se abre el informe. Lo ve quien puede ver el análisis.
create table public.ai_analysis_reviews (
  analysis_id uuid primary key references public.vision_analyses (id) on delete cascade,
  sport_id uuid references public.sports (id) default private.default_sport_id(),
  content text not null check (char_length(content) between 1 and 20000),
  model text not null check (char_length(model) <= 100),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.ai_analysis_reviews enable row level security;

-- La subconsulta respeta los permisos de vision_analyses: solo quien ve el análisis
create policy "ai analysis reviews: ver" on public.ai_analysis_reviews for select to authenticated
  using (exists (select 1 from public.vision_analyses a where a.id = analysis_id));
create policy "ai analysis reviews: crear" on public.ai_analysis_reviews for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (select 1 from public.vision_analyses a where a.id = analysis_id));
