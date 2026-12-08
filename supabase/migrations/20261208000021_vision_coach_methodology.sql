-- PLAYNEX Vision · metodología personalizada DEL ENTRENADOR
-- El entrenador modifica la metodología base (pasos y posición biomecánica de los golpes que quiera).
-- En cuanto un alumno acepta su invitación, los golpes que analiza ese alumno se evalúan con la
-- metodología personalizada del entrenador; los golpes que el entrenador no ha cambiado siguen la base.
-- Sustituye a la personalización por jugador (vision_player_stroke_guides).

create table public.vision_coach_stroke_guides (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  stroke text not null check (stroke ~ '^[a-z0-9_]{2,40}$'),
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  positions jsonb not null check (jsonb_typeof(positions) = 'array'),
  updated_at timestamptz not null default now(),
  unique (coach_id, stroke)
);
alter table public.vision_coach_stroke_guides enable row level security;

create policy "vision_coach_stroke_guides: el entrenador y sus alumnos" on public.vision_coach_stroke_guides for select to authenticated
  using (
    coach_id = (select auth.uid())
    or exists (
      select 1 from public.vision_coach_links l
      where l.coach_id = vision_coach_stroke_guides.coach_id and l.player_id = (select auth.uid()) and l.status = 'active'
    )
    or (select private.is_vision_staff())
  );
create policy "vision_coach_stroke_guides: el entrenador crea" on public.vision_coach_stroke_guides for insert to authenticated
  with check (coach_id = (select auth.uid()) and (select private.can_coach((select auth.uid()))));
create policy "vision_coach_stroke_guides: el entrenador edita" on public.vision_coach_stroke_guides for update to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()) and (select private.can_coach((select auth.uid()))));
create policy "vision_coach_stroke_guides: el entrenador borra" on public.vision_coach_stroke_guides for delete to authenticated
  using (coach_id = (select auth.uid()));
grant select, insert, update, delete on public.vision_coach_stroke_guides to authenticated, service_role;
create trigger vision_coach_stroke_guides_set_updated_at before update on public.vision_coach_stroke_guides
  for each row execute function private.set_updated_at();

-- Lo que hubiera personalizado por jugador pasa al entrenador
insert into public.vision_coach_stroke_guides (coach_id, stroke, steps, positions)
select distinct on (coach_id, stroke) coach_id, stroke, steps, positions
from public.vision_player_stroke_guides
order by coach_id, stroke, updated_at desc
on conflict (coach_id, stroke) do nothing;
drop table public.vision_player_stroke_guides;

-- Versión que se aplica a un golpe de un jugador: la de su entrenador (el vinculado más recientemente
-- que haya personalizado ese golpe). Sin entrenador o sin personalizar: no devuelve nada (= base).
create or replace function public.vision_custom_guide(p_player_id uuid, p_stroke text)
returns table (coach_name text, steps jsonb, positions jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.display_name, 'Entrenador'), g.steps, g.positions
  from public.vision_coach_links l
  join public.vision_coach_stroke_guides g on g.coach_id = l.coach_id and g.stroke = p_stroke
  left join public.profiles p on p.id = l.coach_id
  where l.player_id = p_player_id and l.status = 'active'
    and (p_player_id = (select auth.uid()) or l.coach_id = (select auth.uid()) or (select private.is_vision_staff()))
  order by l.created_at desc
  limit 1;
$$;
revoke execute on function public.vision_custom_guide(uuid, text) from public, anon;
grant execute on function public.vision_custom_guide(uuid, text) to authenticated;
