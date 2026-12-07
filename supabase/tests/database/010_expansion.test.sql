-- Pruebas de la fase 10: deportes preparados para la expansión.
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

select is((select is_active from public.sports where code = 'padel'), true, 'El pádel está activo');
select is((select count(*)::int from public.sports where code in ('tennis', 'pickleball') and not is_active), 2, 'Tenis y pickleball, preparados y desactivados');
set local role anon;
select is(jsonb_array_length(public.list_active_sports()), 1, 'Solo se ofrecen los deportes activos');

select * from finish();
rollback;
