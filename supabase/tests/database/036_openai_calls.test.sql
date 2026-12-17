-- OpenAI: registro de llamadas (solo el equipo lo ve), consumo del mes y memoria por golpe.
begin;
select plan(6);

insert into auth.users (id, email) values ('b0000000-0000-0000-0000-000000000001', 'oa1@test.playnex');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.ai_calls (task, model, status, input_tokens, output_tokens, cost_usd) values ('vision_review', 'gpt-6.3-astra', 'ok', 1000, 500, 0.028) $$,
  'el usuario registra su propia llamada'
);
select throws_ok(
  $$ insert into public.ai_calls (user_id, task, model, status) values (null, 'chat', 'gpt-6.3-astra', 'ok') $$,
  '42501', null, 'no puede registrar llamadas a nombre de otro'
);
select is((select count(*)::int from public.ai_calls), 0, 'un jugador no ve el registro (es del Debug Lab)');
select is(((select public.ai_month_usage()) ->> 'calls')::int, 1, 'el consumo del mes se puede consultar (solo el total)');
select is(((select public.ai_month_usage()) ->> 'cost_usd')::numeric, 0.028, 'y suma el coste');
select ok((select public.vision_ai_memory('volea_cortada_derecha')) ? 'corrections', 'la memoria del golpe devuelve instrucciones y correcciones');

select * from finish();
rollback;
