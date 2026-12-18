-- GNOHUB · 0062 · Laboratorio V3 (solo laboratorio; no toca evaluaciones ni puntuaciones de jugadores).
-- 1) Las pruebas V3 se guardan aparte, en vision_lab_runs (tipo 'v3_eval'), con su clave única:
--    dos peticiones iguales no crean dos trabajos y un resultado solo se reutiliza con la misma clave.
-- 2) Autorizaciones de gasto V3: solo un super_admin puede crearlas, firmadas con su propio usuario,
--    con tope por golpe ≤ 0,172 USD y validez máxima de 7 días. No se editan ni se borran: para
--    retirar una se añade otra con revoked = true (manda la más reciente). El servidor nunca acepta
--    permisos enviados por el navegador.

alter table public.vision_lab_runs drop constraint if exists vision_lab_runs_kind_check;
alter table public.vision_lab_runs add constraint vision_lab_runs_kind_check
  check (kind in ('eval', 'chat_analysis', 'chat_general', 'v3_eval'));

create table public.vision_lab_v3_authorizations (
  id uuid primary key default gen_random_uuid(),
  model text not null check (char_length(model) between 3 and 60),
  max_usd_per_stroke numeric(8, 6) not null check (max_usd_per_stroke > 0 and max_usd_per_stroke <= 0.172),
  price_input numeric(10, 4) not null check (price_input > 0),
  price_output numeric(10, 4) not null check (price_output > 0),
  valid_until timestamptz not null,
  revoked boolean not null default false,
  approved_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint vision_lab_v3_authorizations_window check (valid_until > created_at and valid_until <= created_at + interval '7 days')
);
comment on table public.vision_lab_v3_authorizations is
  'Permisos de gasto del laboratorio V3: solo super_admin, solo añadir; la fila más reciente manda.';
create index vision_lab_v3_authorizations_recent_idx on public.vision_lab_v3_authorizations (created_at desc);
alter table public.vision_lab_v3_authorizations enable row level security;
create policy "vision_lab_v3_authorizations: el equipo las ve" on public.vision_lab_v3_authorizations
  for select to authenticated using ((select private.is_vision_staff()));
create policy "vision_lab_v3_authorizations: solo super_admin las crea" on public.vision_lab_v3_authorizations
  for insert to authenticated with check ((select private.is_super_admin()) and approved_by = (select auth.uid()));
grant select, insert on public.vision_lab_v3_authorizations to authenticated;
