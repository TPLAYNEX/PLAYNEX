-- Corrección del golpe: columnas de trazabilidad y una sola corrección por análisis.
begin;
select plan(4);
select has_column('public', 'vision_analyses', 'stroke', 'cada análisis guarda el golpe con el que se evaluó');
select has_column('public', 'vision_analyses', 'reused_from', 'el análisis corregido sabe de qué análisis reutiliza los datos');
select has_column('public', 'vision_analyses', 'superseded_by', 'el análisis anterior sabe cuál lo sustituye');
select ok(exists(select 1 from pg_indexes where indexname = 'vision_analyses_reused_from_once'), 'un análisis solo se puede corregir una vez (sin duplicados por doble pulsación)');
select * from finish();
rollback;
