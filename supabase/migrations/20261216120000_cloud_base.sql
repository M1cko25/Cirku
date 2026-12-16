-- Cirku Phase 4.1: accounts and cloud base schema.
-- Tables: profiles, projects, project_versions, assets, share_links, custom_parts, ai_usage.
-- RLS is enabled on every table. See vault/01 Plan/ERD.md and vault/04 Memory/Decisions.md ADR-033.
-- Limits (4.7) live in public.cirku_limits() so they are one place to change.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.plan_tier as enum ('free');
create type public.project_visibility as enum ('private', 'unlisted', 'public');
-- model = imported 3D model (GLB), part = embedded custom part package (.cirkupart), thumbnail = PNG
create type public.asset_kind as enum ('model', 'thumbnail', 'part');

-- ---------------------------------------------------------------------------
-- Limits (placeholders from Accounts and Cloud v1, section E; Mico to confirm)
-- ---------------------------------------------------------------------------
create or replace function public.cirku_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'storage_bytes',        500 * 1024 * 1024,  -- per user: versions + assets + uploaded parts
    'model_bytes',          50 * 1024 * 1024,   -- one imported model
    'thumbnail_bytes',      1024 * 1024,        -- one thumbnail
    'part_bytes',           20 * 1024 * 1024,   -- one .cirkupart package
    'document_bytes',       10 * 1024 * 1024,   -- one project version (JSON, binaries are refs)
    'versions_kept',        30,                 -- per project; older versions are pruned
    'share_links_per_day',  20,
    'part_uploads_per_day', 30
  );
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 100),
  avatar_url text check (char_length(avatar_url) <= 1000),
  plan public.plan_tier not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: owner reads" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: owner updates" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- The client may only change its name and avatar, never its plan.
revoke update on public.profiles from anon, authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      new.raw_user_meta_data ->> 'user_name',
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- The local .cirku document id. One cloud project per local project per owner.
  local_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  current_version_id uuid,
  visibility public.project_visibility not null default 'private',
  thumbnail_path text,
  remixed_from_id uuid references public.projects (id) on delete set null,
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, local_id)
);

create index projects_owner_updated_idx on public.projects (owner_id, updated_at desc);

alter table public.projects enable row level security;

create policy "projects: owner reads" on public.projects
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "projects: public read" on public.projects
  for select to anon, authenticated using (visibility = 'public');
create policy "projects: owner inserts" on public.projects
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "projects: owner updates" on public.projects
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "projects: owner deletes" on public.projects
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- project_versions
-- ---------------------------------------------------------------------------
create table public.project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Full project file (project-format). Binaries are Storage refs ("cirku-asset:<path>"), never inline.
  document jsonb not null,
  -- The user who saved it; null = made by the AI assistant (Phase 6).
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  device_name text check (char_length(device_name) <= 100),
  size_bytes integer not null default 0,
  created_at timestamptz not null default now()
);

create index project_versions_project_created_idx
  on public.project_versions (project_id, created_at desc);

alter table public.project_versions enable row level security;

create policy "project_versions: readable with the project" on public.project_versions
  for select to anon, authenticated using (
    exists (
      select 1 from public.projects p
      where p.id = project_id
        and (p.owner_id = (select auth.uid()) or p.visibility = 'public')
    )
  );
create policy "project_versions: owner inserts" on public.project_versions
  for insert to authenticated with check (
    created_by = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );
create policy "project_versions: owner deletes" on public.project_versions
  for delete to authenticated using (
    exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

alter table public.projects
  add constraint projects_current_version_fk
  foreign key (current_version_id) references public.project_versions (id)
  on delete set null deferrable initially deferred;

-- current_version_id must belong to the same project.
create or replace function public.check_current_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.current_version_id is not null and not exists (
    select 1 from public.project_versions v
    where v.id = new.current_version_id and v.project_id = new.id
  ) then
    raise exception 'current_version_id must be a version of this project' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger projects_check_current_version
  before insert or update of current_version_id on public.projects
  for each row execute function public.check_current_version();

-- ---------------------------------------------------------------------------
-- assets (models, thumbnails, embedded custom part packages)
-- ---------------------------------------------------------------------------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  kind public.asset_kind not null,
  storage_path text not null unique,
  meta jsonb not null default '{}'::jsonb,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create index assets_owner_idx on public.assets (owner_id);

alter table public.assets enable row level security;

create policy "assets: owner reads" on public.assets
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "assets: owner inserts" on public.assets
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
  );
create policy "assets: owner updates" on public.assets
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) = (select auth.uid())::text
  );
create policy "assets: owner deletes" on public.assets
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- share_links (created by the share Edge Function through create_share_link)
-- ---------------------------------------------------------------------------
create table public.share_links (
  slug text primary key check (slug ~ '^[A-Za-z0-9]{10,32}$'),
  project_id uuid not null references public.projects (id) on delete cascade,
  version_id uuid references public.project_versions (id) on delete cascade,
  expires_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index share_links_project_idx on public.share_links (project_id);
create index share_links_creator_created_idx on public.share_links (created_by, created_at);

alter table public.share_links enable row level security;

-- Owners see and switch off their own links. Nobody lists other people's links;
-- reading by slug goes through get_share_info / get_share_document (security definer).
create policy "share_links: owner reads" on public.share_links
  for select to authenticated using (
    exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );
create policy "share_links: owner updates" on public.share_links
  for update to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );
-- No insert policy: links are made by create_share_link (rate limited). No delete policy:
-- switching a link off sets revoked_at, so the daily limit cannot be dodged.
revoke insert, delete on public.share_links from anon, authenticated;
revoke update on public.share_links from anon, authenticated;
grant update (revoked_at) on public.share_links to authenticated;

-- ---------------------------------------------------------------------------
-- custom_parts (step 4.9, opt-in uploads to the parts bucket)
-- ---------------------------------------------------------------------------
create table public.custom_parts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- The part id from part.json (e.g. "my_sensor"); one cloud row per local part per owner.
  part_id text not null check (char_length(part_id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 100),
  visibility public.project_visibility not null default 'private',
  version text check (char_length(version) <= 32),
  licence text check (char_length(licence) <= 64),
  source text check (source in ('ai', 'user', 'import')),
  storage_path text unique,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, part_id)
);

alter table public.custom_parts enable row level security;

create policy "custom_parts: owner reads" on public.custom_parts
  for select to authenticated using (owner_id = (select auth.uid()));
-- Public parts are listed. Unlisted parts are read by id through get_shared_part.
create policy "custom_parts: public read" on public.custom_parts
  for select to anon, authenticated using (visibility = 'public');
create policy "custom_parts: owner inserts" on public.custom_parts
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and (storage_path is null or split_part(storage_path, '/', 1) = (select auth.uid())::text)
  );
create policy "custom_parts: owner updates" on public.custom_parts
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and (storage_path is null or split_part(storage_path, '/', 1) = (select auth.uid())::text)
  );
create policy "custom_parts: owner deletes" on public.custom_parts
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- ai_usage (Phase 6; insert by service role only)
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  tokens integer,
  cost numeric(12, 6),
  created_at timestamptz not null default now()
);

create index ai_usage_user_created_idx on public.ai_usage (user_id, created_at);

alter table public.ai_usage enable row level security;

create policy "ai_usage: owner reads" on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.ai_usage from anon, authenticated;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();
create trigger custom_parts_touch before update on public.custom_parts
  for each row execute function public.touch_updated_at();

-- anon gets nothing it does not need.
revoke insert, update, delete on all tables in schema public from anon;
