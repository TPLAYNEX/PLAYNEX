-- Contexto del chat de IA: solo con sesión y solo conocimientos aprobados propios/externos.
begin;
select plan(5);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000e8001', 'chat@test.local');
insert into public.ai_knowledge (title, body, source, status, created_by) values
  ('Remate por tres', 'Para ganar potencia en el remate gira la cadera y el hombro', 'own', 'approved', null),
  ('Remate pendiente', 'Remate con potencia propuesta sin revisar', 'external', 'pending', null),
  ('Remate rechazado', 'Remate con potencia que se rechazó', 'external', 'rejected', null);

select ok(not has_function_privilege('anon', 'public.ai_chat_context(text)', 'EXECUTE'), 'un visitante no la usa');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e8001","role":"authenticated"}', true);
select is(jsonb_array_length(public.ai_chat_context('potencia remate') -> 'knowledge'), 1, 'solo lo aprobado');
select is(public.ai_chat_context('potencia remate') #>> '{knowledge,0,title}', 'Remate por tres', 'devuelve el conocimiento propio');
select ok(char_length(public.ai_chat_context('x') ->> 'instructions') > 0, 'incluye las instrucciones');
select is((select count(*)::int from public.ai_knowledge), 0, 'la tabla sigue cerrada para usuarios');
reset role;

select * from finish();
rollback;
