-- Guías de golpes: lectura para usuarios, edición solo soporte; golpe y tomas en el vídeo.
begin;
select plan(8);

select is((select count(*)::int from public.vision_stroke_guides), 53, 'hay 53 guías de golpes (42 activas + 11 antiguas)');
select is((select required_view::text from public.vision_stroke_guides where stroke = 'bandeja'), 'side', 'la bandeja pide toma lateral obligatoria');
select ok((select bool_and(jsonb_array_length(steps) >= 5 and jsonb_array_length(positions) >= 3) from public.vision_stroke_guides), 'cada guía tiene pasos y posiciones');
select ok((select bool_and(status = 'draft') from public.vision_stroke_guides), 'el contenido inicial está en borrador');

-- Usuario normal
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000c013', 'golpes@test.local');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c013","role":"authenticated"}', true);

select is((select count(*)::int from public.vision_stroke_guides), 53, 'un usuario puede leer las guías');
update public.vision_stroke_guides set name = 'Hackeada' where stroke = 'derecha';
reset role;
select is((select name from public.vision_stroke_guides where stroke = 'derecha'), 'Derecha', 'un usuario normal no puede editar una guía');

select has_column('public', 'vision_videos', 'take_group', 'los vídeos se agrupan por tomas');
select has_column('public', 'vision_analyses', 'contact_t', 'el análisis guarda el instante del impacto');

select * from finish();
rollback;
