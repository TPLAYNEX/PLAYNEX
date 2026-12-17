-- Foto de perfil: almacén con límites y cada usuario solo en su carpeta.
begin;
select plan(5);
select is((select public from storage.buckets where id = 'avatars'), true, 'el almacén de fotos de perfil existe y es de lectura pública');
select is((select file_size_limit from storage.buckets where id = 'avatars'), 2097152::bigint, 'máximo 2 MB por foto');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'avatars:%'), 3, 'subir, cambiar y borrar: solo en la carpeta propia');

insert into auth.users (id, email) values ('a0000000-0000-0000-0000-0000000000a1', 'foto1@test.playnex'), ('a0000000-0000-0000-0000-0000000000a2', 'foto2@test.playnex');
insert into public.profiles (id) values ('a0000000-0000-0000-0000-0000000000a1') on conflict (id) do nothing;
select lives_ok(
  $$ update public.profiles set avatar_url = 'a0000000-0000-0000-0000-0000000000a1/foto-1.jpg' where id = 'a0000000-0000-0000-0000-0000000000a1' $$,
  'se puede guardar una foto de la carpeta propia');
select throws_ok(
  $$ update public.profiles set avatar_url = 'a0000000-0000-0000-0000-0000000000a2/foto-1.jpg' where id = 'a0000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'no se puede apuntar a la foto de otra persona');
select * from finish();
rollback;
