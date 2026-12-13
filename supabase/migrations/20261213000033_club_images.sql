-- Imagen del club (foto o logo) al registrarlo. Se guarda en un almacén público «club-images»,
-- en una carpeta con el id del club; solo el personal del club puede subirla o borrarla.

alter table public.organizations add column if not exists image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-images', 'club-images', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "club images: el club sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'club-images' and (select private.is_org_staff(((storage.foldername(name))[1])::uuid)));
create policy "club images: el club borra" on storage.objects for delete to authenticated
  using (bucket_id = 'club-images' and (select private.is_org_staff(((storage.foldername(name))[1])::uuid)));

create or replace function public.set_club_image(p_org_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_org_staff(p_org_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> p_org_id::text then raise exception 'invalid_path'; end if;
  update public.organizations set image_path = p_path where id = p_org_id;
end;
$$;
revoke execute on function public.set_club_image(uuid, text) from public, anon;
grant execute on function public.set_club_image(uuid, text) to authenticated;
