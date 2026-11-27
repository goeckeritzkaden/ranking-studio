-- Ranking Studio schema (Postgres / Supabase).
-- The local SQLite dev backend (src/server/db/sqlite.ts) mirrors this schema.

create extension if not exists "pgcrypto";

-- Public profile for each auth user ("users" table).
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.projects (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  ordering text not null default 'countdown' check (ordering in ('countdown','countup')),
  title_config jsonb not null,
  global_style jsonb not null,
  music_config jsonb not null default '{}'::jsonb,
  aspect_ratio text not null default '9:16',
  thumbnail_key text,
  duration double precision not null default 0,
  clip_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_owner_idx on public.projects(owner_id, updated_at desc);

create table public.clips (
  id text primary key,
  project_id text not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  sort_order int not null default 0,
  rank int not null default 0,
  source_type text not null default 'upload',
  source_url text,
  storage_key text,      -- normalized render-quality media
  proxy_key text,        -- low-res editor proxy
  thumbnail_key text,
  filmstrip_key text,
  audio_key text,        -- extracted audio for transcription
  source_duration double precision not null default 0,
  width int not null default 0,
  height int not null default 0,
  has_audio boolean not null default false,
  trim_start double precision not null default 0,
  trim_end double precision not null default 0,
  clip_title text not null default '',
  title_color text,
  crop_config jsonb not null default '{}'::jsonb,
  style_config jsonb not null default '{}'::jsonb,
  audio_config jsonb not null default '{}'::jsonb,
  status text not null default 'ready' check (status in ('uploading','processing','transcribing','ready','failed')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clips_project_idx on public.clips(project_id, sort_order);

create table public.captions (
  id uuid primary key default gen_random_uuid(),
  clip_id text not null unique references public.clips(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  status text not null default 'none',
  error text,
  text text not null default '',
  words_json jsonb not null default '[]'::jsonb,
  style_config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Background queue for ingest + transcription.
create table public.jobs (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id text references public.projects(id) on delete cascade,
  clip_id text references public.clips(id) on delete cascade,
  type text not null check (type in ('ingest','transcribe')),
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  payload jsonb not null default '{}'::jsonb,
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index jobs_queue_idx on public.jobs(status, created_at);

create table public.render_jobs (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null references public.projects(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  progress double precision not null default 0,
  snapshot jsonb not null,
  output_key text,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index render_jobs_project_idx on public.render_jobs(project_id, created_at desc);

create table public.assets (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_type text not null check (asset_type in ('music','sfx','video')),
  storage_key text not null,
  name text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Row level security: every row belongs to its owner.
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.clips enable row level security;
alter table public.captions enable row level security;
alter table public.jobs enable row level security;
alter table public.render_jobs enable row level security;
alter table public.assets enable row level security;

create policy "own profile" on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy "own projects" on public.projects for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own clips" on public.clips for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own captions" on public.captions for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "read own jobs" on public.jobs for select using (owner_id = auth.uid());
create policy "read own renders" on public.render_jobs for select using (owner_id = auth.uid());
create policy "own assets" on public.assets for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Atomic queue claims for the worker (service role).
create or replace function public.claim_job(job_types text[]) returns setof public.jobs
language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.jobs j set status = 'processing', attempts = j.attempts + 1, started_at = now()
  where j.id = (
    select id from public.jobs where status = 'queued' and type = any(job_types)
    order by created_at for update skip locked limit 1
  ) returning j.*;
end $$;

create or replace function public.claim_render_job() returns setof public.render_jobs
language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.render_jobs r set status = 'processing', started_at = now()
  where r.id = (
    select id from public.render_jobs where status = 'queued'
    order by created_at for update skip locked limit 1
  ) returning r.*;
end $$;

revoke execute on function public.claim_job(text[]) from public, anon, authenticated;
revoke execute on function public.claim_render_job() from public, anon, authenticated;

-- Private storage bucket for all media (accessed via signed URLs only).
insert into storage.buckets (id, name, public) values ('media', 'media', false) on conflict do nothing;
create policy "owner reads own media" on storage.objects for select
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = auth.uid()::text);
