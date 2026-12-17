-- GNOHUB · historial REVERSIBLE de las instrucciones permanentes (generales y de Vision).
-- Cada vez que cambian, la versión anterior se guarda aquí con su versión y huella; desde
-- Administración → IA se puede ver y restaurar cualquier versión (restaurar también queda guardado).

create table public.ai_settings_history (
  id bigint generated always as identity primary key,
  key text not null check (key in ('instructions', 'vision_instructions')),
  value jsonb not null,
  meta jsonb,
  saved_at timestamptz not null default now(),
  saved_by uuid references auth.users (id) on delete set null
);
create index ai_settings_history_key_idx on public.ai_settings_history (key, saved_at desc);
alter table public.ai_settings_history enable row level security;
create policy "ai_settings_history: el equipo lo ve" on public.ai_settings_history for select to authenticated
  using ((select private.is_vision_staff()));
grant select on public.ai_settings_history to authenticated;

create or replace function private.ai_settings_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.key in ('instructions', 'vision_instructions') and old.value is distinct from new.value then
    insert into public.ai_settings_history (key, value, meta, saved_by)
    values (old.key, old.value, (select s.value from public.ai_settings s where s.key = old.key || '_meta'), auth.uid());
  end if;
  return new;
end;
$$;
create trigger ai_settings_keep_history before update on public.ai_settings
  for each row execute function private.ai_settings_keep_history();
