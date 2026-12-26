-- MediaVault - Esquema para Supabase
-- Ejecuta este script en: Supabase Dashboard > SQL Editor > New query

-- 1) Tablas
create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('movie', 'series', 'book')),
  title text not null,
  description text default '',
  year text default '',
  genre text default '',
  cover_path text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.episodes (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  title text not null,
  file_path text not null,
  episode_number integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  file_path text not null,
  original_name text default '',
  kind text default 'main',
  created_at timestamptz not null default now()
);

create index if not exists idx_media_type_created on public.media(type, created_at desc);
create index if not exists idx_episodes_media on public.episodes(media_id, episode_number);
create index if not exists idx_files_media on public.files(media_id);

-- 2) Row Level Security (RLS)
alter table public.media enable row level security;
alter table public.episodes enable row level security;
alter table public.files enable row level security;

-- Lectura pública (cualquiera puede ver el catálogo)
drop policy if exists "Public read media" on public.media;
create policy "Public read media" on public.media for select using (true);

drop policy if exists "Public read episodes" on public.episodes;
create policy "Public read episodes" on public.episodes for select using (true);

drop policy if exists "Public read files" on public.files;
create policy "Public read files" on public.files for select using (true);

-- Escritura solo para usuarios autenticados (admin)
drop policy if exists "Auth insert media" on public.media;
create policy "Auth insert media" on public.media for insert to authenticated with check (true);

drop policy if exists "Auth update media" on public.media;
create policy "Auth update media" on public.media for update to authenticated using (true) with check (true);

drop policy if exists "Auth delete media" on public.media;
create policy "Auth delete media" on public.media for delete to authenticated using (true);

drop policy if exists "Auth insert episodes" on public.episodes;
create policy "Auth insert episodes" on public.episodes for insert to authenticated with check (true);

drop policy if exists "Auth update episodes" on public.episodes;
create policy "Auth update episodes" on public.episodes for update to authenticated using (true) with check (true);

drop policy if exists "Auth delete episodes" on public.episodes;
create policy "Auth delete episodes" on public.episodes for delete to authenticated using (true);

drop policy if exists "Auth insert files" on public.files;
create policy "Auth insert files" on public.files for insert to authenticated with check (true);

drop policy if exists "Auth update files" on public.files;
create policy "Auth update files" on public.files for update to authenticated using (true) with check (true);

drop policy if exists "Auth delete files" on public.files;
create policy "Auth delete files" on public.files for delete to authenticated using (true);

-- 3) Buckets de Storage (para portadas y archivos)
-- Nota: se crean como públicos para poder reproducir/descargar desde la web.
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('media-files', 'media-files', true)
on conflict (id) do nothing;

-- Políticas de Storage: lectura pública
drop policy if exists "Public read covers" on storage.objects;
create policy "Public read covers" on storage.objects for select using (bucket_id = 'covers');

drop policy if exists "Public read media files" on storage.objects;
create policy "Public read media files" on storage.objects for select using (bucket_id = 'media-files');

-- Políticas de Storage: escritura solo autenticado
drop policy if exists "Auth upload covers" on storage.objects;
create policy "Auth upload covers" on storage.objects for insert to authenticated with check (bucket_id = 'covers');

drop policy if exists "Auth update covers" on storage.objects;
create policy "Auth update covers" on storage.objects for update to authenticated using (bucket_id = 'covers');

drop policy if exists "Auth delete covers" on storage.objects;
create policy "Auth delete covers" on storage.objects for delete to authenticated using (bucket_id = 'covers');

drop policy if exists "Auth upload media files" on storage.objects;
create policy "Auth upload media files" on storage.objects for insert to authenticated with check (bucket_id = 'media-files');

drop policy if exists "Auth update media files" on storage.objects;
create policy "Auth update media files" on storage.objects for update to authenticated using (bucket_id = 'media-files');

drop policy if exists "Auth delete media files" on storage.objects;
create policy "Auth delete media files" on storage.objects for delete to authenticated using (bucket_id = 'media-files');

-- 4) Permisos para la API (necesario para que la web pueda leer/escribir con RLS)
grant usage on schema public to anon, authenticated;
grant select on table public.media, public.episodes, public.files to anon, authenticated;
grant insert, update, delete on table public.media, public.episodes, public.files to authenticated;
