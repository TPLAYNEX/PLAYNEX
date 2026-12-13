-- IA propia de PLAYNEX · memoria base con pgvector, documentos, ajustes y conversaciones.
--
-- Tres tipos de conocimiento, siempre separados:
--   own      → conocimientos del propietario (los escribe o sube en PDF desde el panel).
--   playnex  → copia automática de la metodología de Vision (golpes y memoria base).
--   external → propuestas que la IA encuentra en internet: entran como «pending» y solo
--              cuentan cuando el propietario las aprueba. La IA nunca cambia lo aprobado.
-- La memoria de cada usuario (Mem0) vive en el servidor de IA, no aquí.

create extension if not exists vector with schema extensions;

-- Documentos PDF subidos desde el panel -----------------------------------------------------------
create table public.ai_documents (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid references public.sports (id) default private.default_sport_id(),
  title text not null check (char_length(title) between 2 and 200),
  storage_path text not null unique,
  status text not null default 'uploaded' check (status in ('uploaded', 'processing', 'processed', 'error')),
  error text,
  pages integer,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.ai_documents enable row level security;

-- Conocimientos ------------------------------------------------------------------------------------
create table public.ai_knowledge (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid references public.sports (id) default private.default_sport_id(),
  title text not null check (char_length(title) between 2 and 300),
  body text not null check (char_length(body) between 1 and 60000),
  topic text not null default 'other' check (topic in ('technique', 'tactics', 'biomechanics', 'methodology', 'other')),
  source text not null default 'own' check (source in ('own', 'playnex', 'external')),
  status text not null default 'approved' check (status in ('approved', 'pending', 'rejected')),
  origin_url text check (origin_url is null or char_length(origin_url) <= 2000),
  origin_key text unique, -- identificador de la copia automática (playnex) o del PDF de origen
  document_id uuid references public.ai_documents (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  embedded_at timestamptz -- null = falta calcular los vectores
);
alter table public.ai_knowledge enable row level security;
create index ai_knowledge_status_idx on public.ai_knowledge (status, source);

-- Fragmentos con su vector (Qwen3-Embedding 0.6B → 1024 dimensiones) ---------------------------
create table public.ai_knowledge_chunks (
  id bigint generated always as identity primary key,
  knowledge_id uuid not null references public.ai_knowledge (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  embedding extensions.vector(1024) not null,
  unique (knowledge_id, chunk_index)
);
alter table public.ai_knowledge_chunks enable row level security;
create index ai_knowledge_chunks_embedding_idx on public.ai_knowledge_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- Ajustes de la IA (instrucciones del propietario, temas que investigar…) -------------------------
create table public.ai_settings (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  value jsonb not null,
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.ai_settings enable row level security;
insert into public.ai_settings (key, value, updated_by) values
  ('instructions', to_jsonb('Eres el asistente de PLAYNEX. Explica de forma clara y práctica. En técnica, táctica, biomecánica y metodología de pádel sigue siempre la memoria de PLAYNEX.'::text), null),
  ('research_topics', '["biomecánica del pádel", "técnica de la bandeja y la víbora en pádel", "prevención de lesiones en pádel", "táctica de pádel profesional", "metodología de enseñanza del pádel"]'::jsonb, null),
  ('research_every_hours', '168'::jsonb, null)
on conflict (key) do nothing;

-- Conversaciones de cada usuario (solo las ve su dueño) ------------------------------------------
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title text not null default '' check (char_length(title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ai_conversations enable row level security;
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table public.ai_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) <= 40000),
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.ai_messages enable row level security;
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, id);

-- Permisos ----------------------------------------------------------------------------------------
revoke all on public.ai_documents, public.ai_knowledge, public.ai_knowledge_chunks, public.ai_settings,
  public.ai_conversations, public.ai_messages from anon, authenticated;

grant select, insert, update, delete on public.ai_knowledge, public.ai_documents, public.ai_settings to authenticated;
grant select, insert, delete on public.ai_conversations, public.ai_messages to authenticated;
grant update (title, updated_at) on public.ai_conversations to authenticated;
grant all on public.ai_documents, public.ai_knowledge, public.ai_knowledge_chunks, public.ai_settings,
  public.ai_conversations, public.ai_messages to service_role;

-- El equipo de PLAYNEX gestiona conocimientos, documentos y ajustes
create policy "ai_knowledge: el equipo" on public.ai_knowledge for all to authenticated
  using ((select private.is_platform_staff())) with check ((select private.is_platform_staff()));
create policy "ai_documents: el equipo" on public.ai_documents for all to authenticated
  using ((select private.is_platform_staff())) with check ((select private.is_platform_staff()));
create policy "ai_settings: el equipo" on public.ai_settings for all to authenticated
  using ((select private.is_platform_staff())) with check ((select private.is_platform_staff()));
-- Los fragmentos con vectores solo los usa el servidor de IA (sin acceso desde la web)

-- Cada usuario, solo sus conversaciones
create policy "ai_conversations: las mías" on public.ai_conversations for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "ai_messages: los míos" on public.ai_messages for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = (select auth.uid())));

-- Al editar un conocimiento hay que recalcular sus vectores; al aprobarlo, queda registrado quién
create or replace function private.ai_knowledge_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and (new.body is distinct from old.body or new.title is distinct from old.title) then
    new.embedded_at := null;
  end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') and new.source <> 'playnex' then
    new.approved_by := coalesce(auth.uid(), new.approved_by);
    new.approved_at := now();
  end if;
  return new;
end;
$$;
create trigger ai_knowledge_touch before insert or update on public.ai_knowledge
  for each row execute function private.ai_knowledge_touch();

-- La copia automática de la metodología no se edita a mano: se cambia en Vision
create or replace function private.ai_knowledge_protect_playnex()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and (old.source = 'playnex' or (tg_op = 'UPDATE' and new.source = 'playnex')) then
    raise exception 'playnex_managed' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger ai_knowledge_protect_playnex before update or delete on public.ai_knowledge
  for each row execute function private.ai_knowledge_protect_playnex();

-- Búsqueda por significado en la memoria aprobada (la usa el servidor de IA)
create or replace function public.match_ai_knowledge(p_embedding extensions.vector(1024), p_count integer default 6)
returns table (knowledge_id uuid, title text, content text, source text, origin_url text, similarity double precision)
language sql
stable
set search_path = ''
as $$
  select k.id, k.title, c.content, k.source, k.origin_url,
         1 - (c.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.ai_knowledge_chunks c
  join public.ai_knowledge k on k.id = c.knowledge_id
  where k.status = 'approved'
  order by c.embedding operator(extensions.<=>) p_embedding
  limit greatest(1, least(coalesce(p_count, 6), 20));
$$;
revoke execute on function public.match_ai_knowledge(extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.match_ai_knowledge(extensions.vector, integer) to service_role;

-- Almacén privado de PDF de la memoria
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-documents', 'ai-documents', false, 26214400, array['application/pdf'])
on conflict (id) do nothing;
create policy "ai documents: el equipo sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'ai-documents' and (select private.is_platform_staff()));
create policy "ai documents: el equipo lee" on storage.objects for select to authenticated
  using (bucket_id = 'ai-documents' and (select private.is_platform_staff()));
create policy "ai documents: el equipo borra" on storage.objects for delete to authenticated
  using (bucket_id = 'ai-documents' and (select private.is_platform_staff()));
