-- Metodología v3: la evaluación general ya no incluye «Desplazamientos».
-- Se crea a partir de la versión activa quitando esa área y sus indicadores, y se activa
-- solo si la activa es la v2 de partida (si el equipo técnico ya hizo su versión, no se toca).
do $$
declare
  v_sport uuid := (select id from public.sports where code = 'padel');
  v_active record;
begin
  select * into v_active from public.vision_methodologies where sport_id = v_sport and status = 'active';
  if v_active.version is distinct from 2 then return; end if;
  insert into public.vision_methodologies (sport_id, version, name, status, notes, config)
  values (
    v_sport, 3, 'Mecánica del golpe v3 (sin validar)', 'draft',
    'Como la v2, sin el área «Desplazamientos».',
    jsonb_set(
      jsonb_set(v_active.config, '{areas}',
        coalesce((select jsonb_agg(a) from jsonb_array_elements(v_active.config -> 'areas') a where a ->> 'code' <> 'desplazamientos'), '[]'::jsonb)),
      '{indicators}',
      coalesce((select jsonb_agg(i) from jsonb_array_elements(v_active.config -> 'indicators') i where i ->> 'area' <> 'desplazamientos'), '[]'::jsonb))
  )
  on conflict (sport_id, version) do nothing;
  update public.vision_methodologies set status = 'archived' where sport_id = v_sport and status = 'active';
  update public.vision_methodologies set status = 'active', activated_at = now() where sport_id = v_sport and version = 3;
end;
$$;
