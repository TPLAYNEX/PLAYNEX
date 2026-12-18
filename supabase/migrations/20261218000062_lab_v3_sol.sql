-- GNOHUB · 0062 · Laboratorio V3 con el evaluador real (prueba ciega). SOLO AÑADE: dos tablas y dos
-- funciones nuevas; no modifica tablas, restricciones ni datos existentes (V2 y jugadores intactos).
--
-- 1) vision_lab_v3_authorizations: autorización explícita de UN SOLO USO para UN análisis. Solo la crea
--    un super_admin, firmada con su propio usuario, con tope ≤ 0,172 USD por golpe y validez ≤ 2 días.
--    No se edita ni se borra desde la API; se consume una única vez con lab_v3_consume_authorization.
-- 2) vision_lab_v3_runs: cada prueba real, separada de las evaluaciones de jugadores. Una por autorización.

create table public.vision_lab_v3_authorizations (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  model text not null check (char_length(model) between 3 and 60),
  max_usd_per_stroke numeric(8, 6) not null check (max_usd_per_stroke > 0 and max_usd_per_stroke <= 0.172),
  price_input numeric(10, 4) not null check (price_input > 0),
  price_output numeric(10, 4) not null check (price_output > 0),
  valid_until timestamptz not null,
  approved_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null,
  constraint vision_lab_v3_authorizations_window check (valid_until > created_at and valid_until <= created_at + interval '2 days')
);
comment on table public.vision_lab_v3_authorizations is
  'Laboratorio V3: autorización de gasto de un solo uso por análisis (solo super_admin).';
create index vision_lab_v3_authorizations_analysis_idx on public.vision_lab_v3_authorizations (analysis_id, created_at desc);
alter table public.vision_lab_v3_authorizations enable row level security;
create policy "vision_lab_v3_authorizations: el equipo las ve" on public.vision_lab_v3_authorizations
  for select to authenticated using ((select private.is_vision_staff()));
create policy "vision_lab_v3_authorizations: solo super_admin, sin usar" on public.vision_lab_v3_authorizations
  for insert to authenticated with check (
    (select private.is_super_admin()) and approved_by = (select auth.uid()) and used_at is null and used_by is null
  );
grant select, insert on public.vision_lab_v3_authorizations to authenticated;

create table public.vision_lab_v3_runs (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.vision_analyses (id) on delete cascade,
  authorization_id uuid not null unique references public.vision_lab_v3_authorizations (id) on delete cascade,
  model text not null check (char_length(model) between 3 and 60),
  planned_worst_usd numeric(8, 6) not null check (planned_worst_usd >= 0 and planned_worst_usd <= 0.172),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  result jsonb not null default '{}'::jsonb check (pg_column_size(result) <= 200000),
  error text check (char_length(error) <= 1000),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
comment on table public.vision_lab_v3_runs is 'Laboratorio V3: pruebas reales, separadas de las evaluaciones de jugadores.';
create index vision_lab_v3_runs_created_idx on public.vision_lab_v3_runs (created_at desc);
alter table public.vision_lab_v3_runs enable row level security;
create policy "vision_lab_v3_runs: el equipo las ve" on public.vision_lab_v3_runs
  for select to authenticated using ((select private.is_vision_staff()));
grant select on public.vision_lab_v3_runs to authenticated;

-- Consume de forma ATÓMICA una autorización (una sola vez) y abre su prueba. Devuelve el id de la
-- prueba o null si ya se usó, caducó, es de otro análisis o el peor caso supera su tope.
create function public.lab_v3_consume_authorization(p_authorization uuid, p_analysis uuid, p_planned_worst numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_model text;
  v_run uuid;
begin
  if not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.vision_lab_v3_authorizations
     set used_at = now(), used_by = auth.uid()
   where id = p_authorization
     and analysis_id = p_analysis
     and used_at is null
     and valid_until > now()
     and p_planned_worst >= 0
     and p_planned_worst <= max_usd_per_stroke
  returning model into v_model;
  if not found then
    return null;
  end if;
  insert into public.vision_lab_v3_runs (analysis_id, authorization_id, model, planned_worst_usd, created_by)
  values (p_analysis, p_authorization, v_model, p_planned_worst, auth.uid())
  returning id into v_run;
  return v_run;
end;
$$;
revoke all on function public.lab_v3_consume_authorization(uuid, uuid, numeric) from public, anon;
grant execute on function public.lab_v3_consume_authorization(uuid, uuid, numeric) to authenticated;

-- Cierra una prueba propia en curso (una sola vez).
create function public.lab_v3_finish_run(p_run uuid, p_status text, p_cost numeric, p_result jsonb, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('completed', 'failed') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  update public.vision_lab_v3_runs
     set status = p_status, cost_usd = greatest(p_cost, 0), result = coalesce(p_result, '{}'::jsonb), error = left(p_error, 1000), completed_at = now()
   where id = p_run and created_by = auth.uid() and status = 'running';
  return found;
end;
$$;
revoke all on function public.lab_v3_finish_run(uuid, text, numeric, jsonb, text) from public, anon;
grant execute on function public.lab_v3_finish_run(uuid, text, numeric, jsonb, text) to authenticated;
