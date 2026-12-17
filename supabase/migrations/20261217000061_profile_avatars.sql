-- Foto de perfil OPCIONAL del jugador. Almacén público «avatars» (la foto se ve junto a su nombre),
-- con una carpeta por usuario: solo el propio usuario puede subir, cambiar o borrar la suya.
-- profiles.avatar_url guarda la ruta dentro del almacén (siempre en la carpeta del propio usuario).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: el usuario sube la suya" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: el usuario cambia la suya" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: el usuario borra la suya" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- La ruta guardada solo puede apuntar a la carpeta del propio usuario
alter table public.profiles add constraint profiles_avatar_own_folder
  check (avatar_url is null or (split_part(avatar_url, '/', 1) = id::text and avatar_url ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,80}\.(jpg|png|webp)$')) not valid;
