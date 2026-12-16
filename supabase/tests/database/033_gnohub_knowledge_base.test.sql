-- GNOHUB: base de conocimiento ampliable (referencias, perfiles, rangos validados, vídeos de referencia).
-- El contenido se importa de forma privada desde el panel; aquí se prueban la estructura y la seguridad.
begin;
select plan(7);

select has_table('public', 'vision_references', 'tabla de referencias (manuales, guías, investigaciones, correcciones)');
select has_table('public', 'vision_stroke_profiles', 'tabla de perfiles de cada golpe');
select has_table('public', 'vision_reference_ranges', 'tabla de rangos biomecánicos validados con datos');
select has_table('public', 'vision_reference_clips', 'tabla de vídeos de referencia de profesionales');
select has_column('public', 'vision_analyses', 'racket_track', 'preparado para el seguimiento de pala');
select is((select count(*)::int from public.ai_documents), 0, 'el PDF anterior de la memoria está borrado');

-- Un jugador cualquiera no puede añadir referencias (solo el equipo de soporte)
insert into auth.users (id, email) values ('ad000000-0000-0000-0000-0000000a0461', 'gno@test.local');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ad000000-0000-0000-0000-0000000a0461","role":"authenticated"}', true);
select throws_ok(
  $$insert into public.vision_references (slug, title, kind) values ('mi-estudio', 'Mi estudio', 'research')$$,
  '42501', null, 'un jugador no puede añadir referencias'
);

select * from finish();
rollback;
