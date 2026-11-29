-- PLAYNEX · 0006 · Datos base imprescindibles también en producción
-- (seed.sql solo se carga en local; `supabase db push` no lo ejecuta).
insert into public.sports (code, name, players_per_side)
values ('padel', 'Pádel', 2)
on conflict (code) do nothing;
