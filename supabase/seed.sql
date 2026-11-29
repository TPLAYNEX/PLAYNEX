-- Datos base (también se cargan en local con `supabase db reset`).
insert into public.sports (code, name, players_per_side)
values ('padel', 'Pádel', 2)
on conflict (code) do nothing;
