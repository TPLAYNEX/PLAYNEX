-- 1) Textos de la IA por análisis: además de «complement», «summary» e «intro»:
--    «summary_position» → el resumen cuando la nota incluye la biomecánica («Incluir biomecánica en la nota»);
--    «visual»           → la revisión visual de la IA (JSON) a partir de la tira de 6 fotos del golpe.
alter table public.ai_analysis_reviews drop constraint if exists ai_analysis_reviews_kind_check;
alter table public.ai_analysis_reviews add constraint ai_analysis_reviews_kind_check
  check (kind in ('complement', 'summary', 'summary_position', 'intro', 'visual'));

-- 2) Tira de 6 fotos del golpe (preparación → impacto → terminación) que mira la IA
alter table public.vision_analyses add column if not exists keyframes_path text
  check (keyframes_path is null or keyframes_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-keys\.jpg$');

-- 3) Metodología v5: añade «Técnica vista por la IA» (empuñadura, tronco y peso, giro de hombros,
--    preparación de la pala, cadena cinética y terminación), con mucho peso. Se crea a partir de la
--    activa y se activa solo si la activa es la v4 de partida.
do $$
declare
  v_sport uuid := (select id from public.sports where code = 'padel');
  v_active record;
begin
  select * into v_active from public.vision_methodologies where sport_id = v_sport and status = 'active';
  if v_active.version is distinct from 4 then return; end if;

  insert into public.vision_methodologies (sport_id, version, name, status, notes, config)
  values (
    v_sport, 5, 'El golpe completo + técnica vista por la IA v5 (sin validar)', 'draft',
    'Como la v4, más la revisión visual de la IA sobre 6 fotos del golpe (empuñadura, tronco, hombros, pala, cadena cinética y terminación). La nota global no puede superar la nota visual + 0,5.',
    jsonb_set(
      jsonb_set(v_active.config, '{areas}', (v_active.config -> 'areas') || $j$[
        {"code": "tecnica_visual", "name": "Técnica vista por la IA", "weight": 1.5}
      ]$j$::jsonb),
      '{indicators}', (v_active.config -> 'indicators') || $j$[
        {"code": "grip", "name": "Empuñadura", "area": "tecnica_visual", "metric": "ai_grip",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1.5, "impact": 5,
         "issue": "Empuñadura incorrecta para este golpe", "strength": "Buena empuñadura"},
        {"code": "trunk", "name": "Peso y tronco hacia delante", "area": "tecnica_visual", "metric": "ai_trunk",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1, "impact": 4,
         "issue": "El peso y el tronco no van hacia delante", "strength": "Peso y tronco hacia la bola"},
        {"code": "shoulders", "name": "Giro de hombros", "area": "tecnica_visual", "metric": "ai_shoulders",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1, "impact": 4,
         "issue": "Apenas giras los hombros", "strength": "Buen giro de hombros"},
        {"code": "racket_prep", "name": "Preparación de la pala", "area": "tecnica_visual", "metric": "ai_racket_prep",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1, "impact": 4,
         "issue": "Preparación de la pala poco adecuada (demasiado atrás o tarde)", "strength": "Preparación de la pala correcta"},
        {"code": "kinetic_chain", "name": "Cadena cinética", "area": "tecnica_visual", "metric": "ai_kinetic_chain",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1.5, "impact": 5,
         "issue": "La cadena cinética no está bien encadenada", "strength": "Buena cadena cinética"},
        {"code": "finish_visual", "name": "Terminación y vuelta a la posición", "area": "tecnica_visual", "metric": "ai_finish",
         "scale": {"type": "higher", "poor": 3, "good": 6, "excellent": 9}, "weight": 1, "impact": 4,
         "issue": "No vuelves a la posición después de golpear", "strength": "Vuelves bien a la posición"}
      ]$j$::jsonb
    )
  )
  on conflict (sport_id, version) do nothing;
  update public.vision_methodologies set status = 'archived' where sport_id = v_sport and status = 'active';
  update public.vision_methodologies set status = 'active', activated_at = now() where sport_id = v_sport and version = 5;
end;
$$;
