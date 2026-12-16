-- GNOHUB · motor biomecánico funcional (Documento 03 «Rangos y validación biomecánica funcional»).
-- Solo ESTRUCTURA (el repositorio es público): el contenido de la configuración se importa en privado
-- desde Administración → Vision → Base de conocimiento.
--  1) Configuración VERSIONADA del motor: rangos preferentes y de tolerancia, márgenes de
--     incertidumbre, familias de cadena cinética, secuencias temporales, ponderaciones y reglas por
--     golpe. Se cambia sin reprogramar; solo una versión activa. Los valores v0.1 son provisionales.
--  2) Resultado del motor por análisis (medición + evaluación), para el informe y la validación.
--  3) Revisiones de entrenadores expertos (confirmar / rechazar / modificar cada diagnóstico): se
--     guardan como datos de validación y NO cambian las referencias generales automáticamente.
--  4) Perfiles de golpe ampliados (articulaciones, variables prioritarias, relaciones, observabilidad).

create table public.vision_biomech_configs (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.sports (id) default private.default_sport_id(),
  version text not null check (version ~ '^[0-9A-Za-z._-]{1,40}$'),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  provisional boolean not null default true,
  config jsonb not null,
  notes text check (char_length(notes) <= 4000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (sport_id, version)
);
create unique index vision_biomech_configs_one_active on public.vision_biomech_configs (sport_id) where status = 'active';
alter table public.vision_biomech_configs enable row level security;
create policy "vision_biomech_configs: lectura" on public.vision_biomech_configs for select to authenticated using (true);
create policy "vision_biomech_configs: soporte edita" on public.vision_biomech_configs for all to authenticated
  using ((select private.is_vision_staff())) with check ((select private.is_vision_staff()));
grant select, insert, update, delete on public.vision_biomech_configs to authenticated, service_role;

create table public.vision_biomech_results (
  analysis_id uuid primary key references public.vision_analyses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  config_id uuid references public.vision_biomech_configs (id) on delete set null,
  engine text not null check (char_length(engine) <= 60),
  measurement jsonb not null,
  result jsonb not null,
  score numeric(5, 2) check (score is null or score between 0 and 100),
  confidence numeric(4, 3) not null check (confidence between 0 and 1),
  classification text not null check (classification in ('compatible', 'functional_variant', 'requires_review', 'not_evaluable')),
  created_at timestamptz not null default now()
);
alter table public.vision_biomech_results enable row level security;
create policy "vision_biomech_results: el jugador ve los suyos" on public.vision_biomech_results for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_vision_staff()) or (select private.is_linked_coach(user_id)));
create policy "vision_biomech_results: el jugador guarda los suyos" on public.vision_biomech_results for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.vision_analyses a where a.id = analysis_id and a.user_id = (select auth.uid()))
  );
grant select, insert on public.vision_biomech_results to authenticated;
grant select, insert, update, delete on public.vision_biomech_results to service_role;

create table public.vision_diagnosis_reviews (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  player_id uuid not null references auth.users (id) on delete cascade,
  item_key text not null check (item_key ~ '^[a-z0-9_:.-]{1,80}$'),
  item_label text not null check (char_length(item_label) between 1 and 500),
  verdict text not null check (verdict in ('confirm', 'reject', 'modify')),
  modified_text text check (char_length(modified_text) <= 1000),
  comment text check (char_length(comment) <= 2000),
  reviewer_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (analysis_id, item_key, reviewer_id),
  check (verdict <> 'modify' or modified_text is not null)
);
alter table public.vision_diagnosis_reviews enable row level security;
create policy "vision_diagnosis_reviews: ver" on public.vision_diagnosis_reviews for select to authenticated
  using (player_id = (select auth.uid()) or reviewer_id = (select auth.uid()) or (select private.is_vision_staff()) or (select private.is_linked_coach(player_id)));
create policy "vision_diagnosis_reviews: entrenador o equipo revisa" on public.vision_diagnosis_reviews for insert to authenticated
  with check (
    reviewer_id = (select auth.uid())
    and ((select private.is_vision_staff()) or (select private.is_linked_coach(player_id)))
    and exists (select 1 from public.vision_analyses a where a.id = analysis_id and a.user_id = player_id)
  );
create policy "vision_diagnosis_reviews: el revisor cambia la suya" on public.vision_diagnosis_reviews for update to authenticated
  using (reviewer_id = (select auth.uid())) with check (reviewer_id = (select auth.uid()));
grant select, insert, update on public.vision_diagnosis_reviews to authenticated;
grant select, insert, update, delete on public.vision_diagnosis_reviews to service_role;

alter table public.vision_stroke_profiles
  add column if not exists knowledge_version text not null default '0.1',
  add column if not exists mechanics text not null default '',
  add column if not exists relevant_joints text[] not null default '{}',
  add column if not exists priority_variables text[] not null default '{}',
  add column if not exists segment_relations text not null default '',
  add column if not exists error_consequences text not null default '',
  add column if not exists observability text not null default '';
