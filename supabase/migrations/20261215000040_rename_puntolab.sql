-- El proyecto pasa a llamarse PuntoLab: se cambia el nombre en los contenidos guardados que ve
-- el usuario (memoria y metodología de Vision, conocimientos e instrucciones de la IA).
-- No se tocan las conversaciones ni nada escrito por los usuarios.
do $$
declare
  r record;
begin
  for r in
    select c.table_name, c.column_name, c.data_type
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public'
      and c.table_name in ('vision_knowledge', 'vision_methodologies', 'vision_stroke_guides', 'vision_exercises', 'vision_tutorials', 'ai_knowledge', 'ai_settings')
      and c.data_type in ('text', 'jsonb')
  loop
    if r.data_type = 'jsonb' then
      execute format(
        'update public.%I set %I = replace(replace(%I::text, ''PLAYNEX'', ''PuntoLab''), ''Playnex'', ''PuntoLab'')::jsonb where %I::text ~ ''PLAYNEX|Playnex''',
        r.table_name, r.column_name, r.column_name, r.column_name);
    else
      execute format(
        'update public.%I set %I = replace(replace(%I, ''PLAYNEX'', ''PuntoLab''), ''Playnex'', ''PuntoLab'') where %I ~ ''PLAYNEX|Playnex''',
        r.table_name, r.column_name, r.column_name, r.column_name);
    end if;
  end loop;
end;
$$;
