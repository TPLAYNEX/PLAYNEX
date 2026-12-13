-- IA propia: memoria base, propuestas, conversaciones privadas y búsqueda por vectores.
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a1001', 'admin-ia@test.local'),
  ('00000000-0000-0000-0000-0000000a1002', 'jugador-ia@test.local'),
  ('00000000-0000-0000-0000-0000000a1003', 'otro-ia@test.local');
insert into public.platform_roles (user_id, role) values ('00000000-0000-0000-0000-0000000a1001', 'super_admin');

select ok((select relrowsecurity from pg_class where oid = 'public.ai_knowledge'::regclass), 'conocimientos con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.ai_knowledge_chunks'::regclass), 'vectores con RLS');
select ok(not has_table_privilege('authenticated', 'public.ai_knowledge_chunks', 'SELECT'), 'la web no lee los vectores');
select ok(not has_function_privilege('authenticated', 'public.match_ai_knowledge(extensions.vector, integer)', 'EXECUTE'), 'solo el servidor de IA busca por vectores');

-- El administrador añade un conocimiento propio (queda aprobado por él)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1001","role":"authenticated"}', true);
insert into public.ai_knowledge (title, body, topic) values ('Bandeja', 'Codo alto y golpe de control.', 'technique');
select is((select approved_by from public.ai_knowledge where title = 'Bandeja'), '00000000-0000-0000-0000-0000000a1001'::uuid, 'queda registrado quién lo aprobó');

-- Un jugador no ve la memoria ni puede escribir en ella
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1002","role":"authenticated"}', true);
select is((select count(*)::int from public.ai_knowledge), 0, 'un jugador no ve la gestión de la memoria');
select throws_ok($$ insert into public.ai_knowledge (title, body) values ('Truco', 'x') $$, '42501', null, 'un jugador no añade conocimientos');

-- Conversaciones: cada uno las suyas
insert into public.ai_conversations (id, title) values ('00000000-0000-0000-0000-0000000a1010', 'Mi bandeja');
insert into public.ai_messages (conversation_id, role, content) values ('00000000-0000-0000-0000-0000000a1010', 'user', '¿Cómo hago la bandeja?');
select is((select count(*)::int from public.ai_messages), 1, 'el jugador guarda su conversación');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a1003","role":"authenticated"}', true);
select is((select count(*)::int from public.ai_messages), 0, 'otro usuario no ve conversaciones ajenas');
select throws_ok($$ insert into public.ai_messages (conversation_id, role, content) values ('00000000-0000-0000-0000-0000000a1010', 'user', 'hola') $$,
  '42501', null, 'nadie escribe en una conversación ajena');
reset role;

-- La búsqueda por significado solo devuelve conocimientos aprobados
insert into public.ai_knowledge (id, title, body, status, source) values
  ('00000000-0000-0000-0000-0000000a1020', 'Propuesta externa', 'Estudio', 'pending', 'external');
insert into public.ai_knowledge_chunks (knowledge_id, chunk_index, content, embedding)
select '00000000-0000-0000-0000-0000000a1020', 0, 'Estudio', array_fill(0.1, array[1024])::extensions.vector;
insert into public.ai_knowledge_chunks (knowledge_id, chunk_index, content, embedding)
select id, 0, body, array_fill(0.1, array[1024])::extensions.vector from public.ai_knowledge where title = 'Bandeja';
select is((select count(*)::int from public.match_ai_knowledge(array_fill(0.1, array[1024])::extensions.vector, 5)), 1,
  'las propuestas pendientes no se usan hasta aprobarlas');
select is((select title from public.match_ai_knowledge(array_fill(0.1, array[1024])::extensions.vector, 5)), 'Bandeja', 'encuentra el conocimiento aprobado');

select * from finish();
rollback;
