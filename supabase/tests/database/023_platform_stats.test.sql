-- Cifras públicas de la página de inicio.
begin;
select plan(4);

insert into public.organizations (id, name, slug, country_code, time_zone, currency)
  values ('00000000-0000-0000-0000-0000000f7010', 'Club Cifras', 'club-cifras', 'PT', 'Europe/Lisbon', 'EUR');

set local role anon;
select ok((public.platform_stats() ->> 'strokes')::int = 36, 'un visitante ve los 36 golpes de la metodología base');
select ok(not exists (select 1 from public.organizations o where o.slug = 'club-cifras' and o.status = 'active'), 'el club nuevo sigue pendiente');
select ok(public.platform_stats() ? 'clubs' and public.platform_stats() ? 'players', 'devuelve los totales');
reset role;

update public.organizations set status = 'active' where slug = 'club-cifras';
set local role anon;
select ok((public.platform_stats() ->> 'countries')::int >= 1, 'cuenta los países de los clubes activos');
reset role;

select * from finish();
rollback;
