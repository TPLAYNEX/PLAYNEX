-- Pruebas de la fase 5: pagos preparados y desactivados.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('aa000000-0000-0000-0000-000000000001', 'duena-pagos@test.playnex'),
  ('aa000000-0000-0000-0000-000000000002', 'super-pagos@test.playnex');
insert into public.platform_roles (user_id, role) values ('aa000000-0000-0000-0000-000000000002', 'super_admin');
insert into public.organizations (id, name, slug, country_code, time_zone, currency)
values ('aa100000-0000-0000-0000-000000000001', 'Club Pagos', 'club-pagos', 'ES', 'Europe/Madrid', 'EUR');
update public.organizations set status = 'active' where id = 'aa100000-0000-0000-0000-000000000001';
insert into public.organization_members (organization_id, user_id, role)
values ('aa100000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000001', 'owner')
on conflict do nothing;

-- 1
select is(public.payments_enabled(), false, 'Los pagos online empiezan desactivados');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
update public.organizations
set online_payments_enabled = true, stripe_account_id = 'acct_falso'
where id = 'aa100000-0000-0000-0000-000000000001';
-- 2
select is(
  (select stripe_account_id from public.organizations where id = 'aa100000-0000-0000-0000-000000000001'),
  null,
  'Un club no puede escribir a mano su cuenta de Stripe'
);
-- 3
select is(
  (select online_payments_enabled from public.organizations where id = 'aa100000-0000-0000-0000-000000000001'),
  false,
  'Sin cuenta conectada ni pagos activos, el club no puede activar el cobro online'
);
-- 4
select throws_ok(
  $$ insert into public.payments (organization_id, kind, reference_id, amount_cents, currency)
     values ('aa100000-0000-0000-0000-000000000001', 'booking', gen_random_uuid(), 3000, 'EUR') $$,
  '42501', null,
  'Nadie registra pagos desde la web'
);
-- 5
select throws_ok(
  $$ select public.record_payment_event('cs_test', 'pi_test', 'succeeded') $$,
  '42501', null,
  'Solo el servidor (clave de servicio) registra eventos de Stripe'
);
-- 6: un club no puede activar los pagos de la plataforma
update public.platform_settings set value = '{"enabled": true}' where key = 'payments';
select is(public.payments_enabled(), false, 'Solo super_admin activa los pagos de la plataforma');

-- 7-8: super_admin los activa; con la cuenta conectada por el servidor, el club ya puede cobrar online
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
update public.platform_settings set value = '{"enabled": true, "provider": "stripe", "fee_bps": 0, "fee_fixed_cents": 0}' where key = 'payments';
select is(public.payments_enabled(), true, 'super_admin puede activar los pagos');
update public.organizations set stripe_account_id = 'acct_123' where id = 'aa100000-0000-0000-0000-000000000001';
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
update public.organizations set online_payments_enabled = true where id = 'aa100000-0000-0000-0000-000000000001';
select is(public.payments_enabled('aa100000-0000-0000-0000-000000000001'), true, 'Con todo listo, el club activa el cobro online');

select * from finish();
rollback;
