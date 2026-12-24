-- Cirku Phase 11, stage 1: marketplace with free sharing (ADR-109, ADR-110).
--
-- A listing has a public face (market_listings) and submissions (market_versions). Makers only ever
-- edit a submission; a reviewer's approval copies it to the listing. So a live listing cannot change
-- without a review, and it stays up while its update is being checked.
--
-- Clients read tables through RLS and write only through the functions below. Errors raised as
-- 'limit:<name>:<message>' or 'market:<name>:<message>' are shown to the user as is.

-- ---------------------------------------------------------------------------
-- Types and limits
-- ---------------------------------------------------------------------------
create type public.market_kind as enum ('part', 'code', 'circuit', 'world', 'setup');
-- new: never live. down: taken down by its maker. removed: taken down by Cirku.
create type public.market_status as enum ('new', 'live', 'down', 'removed');
create type public.market_review_state as enum ('draft', 'review', 'changes', 'rejected', 'approved');

create or replace function public.market_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'live_listings',     5,                  -- live or in review, free or paid
    'total_listings',    30,                 -- with drafts and taken-down ones
    'file_bytes',        10 * 1024 * 1024,   -- one .cirku or .cirkupart
    'picture_bytes',     1024 * 1024,
    'pictures',          5,                  -- per listing
    'storage_bytes',     150 * 1024 * 1024,  -- 5 full listings, twice: an update sits beside the live copy
    'downloads_per_day', 30,
    'reports_per_day',   10
  );
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
-- The name others see. Never filled in from the account: profiles.display_name can be the start of
-- the user's email address.
create table public.market_profiles (
  id uuid primary key references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  bio text not null default '' check (char_length(bio) <= 300),
  official boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index market_profiles_name_idx on public.market_profiles (lower(name));

create table public.market_reviewers (
  user_id uuid primary key references public.profiles (id) on delete cascade
);

create table public.market_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.market_profiles (id) on delete cascade,
  kind public.market_kind not null,
  status public.market_status not null default 'new',
  -- Copied from the approved submission; empty until the first approval.
  version integer not null default 0,
  title text not null default '',
  description text not null default '',
  licence text,
  pictures text[] not null default '{}',
  boards text[] not null default '{}',
  summary jsonb not null default '{}'::jsonb,
  min_app_version text,
  file_path text,
  file_bytes bigint not null default 0,
  got_count integer not null default 0,
  rating_count integer not null default 0,
  rating_sum integer not null default 0,
  removed_reason text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', title), 'A') || setweight(to_tsvector('simple', description), 'B')
  ) stored
);
create index market_listings_live_idx on public.market_listings (published_at desc) where status = 'live';
create index market_listings_owner_idx on public.market_listings (owner_id);
create index market_listings_search_idx on public.market_listings using gin (search);

create table public.market_versions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.market_listings (id) on delete cascade,
  number integer not null,
  state public.market_review_state not null default 'draft',
  title text not null default '' check (char_length(title) <= 80),
  description text not null default '' check (char_length(description) <= 4000),
  licence text check (licence in ('CC-BY-4.0', 'CC-BY-SA-4.0', 'CC0-1.0')),
  pictures text[] not null default '{}',
  boards text[] not null default '{}',
  -- What the app counted: { parts, wires, files, ... }.
  summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) <= 16384),
  -- What the maker said about custom parts and 3D models.
  declarations jsonb not null default '[]'::jsonb check (pg_column_size(declarations) <= 16384),
  min_app_version text check (char_length(min_app_version) <= 32),
  file_path text not null,
  file_bytes bigint not null,
  message text not null default '' check (char_length(message) <= 1000),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (listing_id, number)
);
create index market_versions_review_idx on public.market_versions (submitted_at) where state = 'review';

-- "My library".
create table public.market_library (
  user_id uuid not null references public.profiles (id) on delete cascade,
  listing_id uuid not null references public.market_listings (id) on delete cascade,
  version integer not null,
  got_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);
create index market_library_listing_idx on public.market_library (listing_id);

-- One row per download. A fresh one lets its user read the file, and they count for the daily limit.
create table public.market_downloads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  file_path text not null,
  created_at timestamptz not null default now()
);
create index market_downloads_user_idx on public.market_downloads (user_id, created_at);

create table public.market_reviews (
  listing_id uuid not null references public.market_listings (id) on delete cascade,
  user_id uuid not null references public.market_profiles (id) on delete cascade,
  stars integer not null check (stars between 1 and 5),
  body text not null default '' check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id)
);

create table public.market_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.market_listings (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in ('copied', 'broken', 'harmful', 'private', 'other')),
  body text not null default '' check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index market_reports_open_idx on public.market_reports (created_at) where resolved_at is null;

-- ---------------------------------------------------------------------------
-- Who may read what
-- ---------------------------------------------------------------------------
create or replace function public.market_is_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.market_reviewers r where r.user_id = auth.uid());
$$;

create or replace function public.market_owns(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.market_listings l where l.id = p_listing and l.owner_id = auth.uid()
  );
$$;

create or replace function public.market_has(p_listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.market_library m where m.listing_id = p_listing and m.user_id = auth.uid()
  );
$$;

alter table public.market_profiles enable row level security;
alter table public.market_reviewers enable row level security;
alter table public.market_listings enable row level security;
alter table public.market_versions enable row level security;
alter table public.market_library enable row level security;
alter table public.market_downloads enable row level security;
alter table public.market_reviews enable row level security;
alter table public.market_reports enable row level security;

create policy "market_profiles: everyone reads" on public.market_profiles
  for select to anon, authenticated using (true);
create policy "market_listings: live ones are public" on public.market_listings
  for select to anon, authenticated using (status = 'live');
create policy "market_listings: owner, holders and reviewers read" on public.market_listings
  for select to authenticated using (
    owner_id = (select auth.uid()) or (select public.market_is_reviewer()) or public.market_has(id)
  );
create policy "market_versions: owner and reviewers read" on public.market_versions
  for select to authenticated using (
    public.market_owns(listing_id)
    or (state <> 'draft' and (select public.market_is_reviewer()))
  );
create policy "market_library: own rows" on public.market_library
  for select to authenticated using (user_id = (select auth.uid()));
create policy "market_reviews: everyone reads" on public.market_reviews
  for select to anon, authenticated using (
    exists (select 1 from public.market_listings l where l.id = listing_id)
  );
create policy "market_reports: reviewers read" on public.market_reports
  for select to authenticated using ((select public.market_is_reviewer()));

revoke all on public.market_profiles, public.market_reviewers, public.market_listings,
  public.market_versions, public.market_library, public.market_downloads, public.market_reviews,
  public.market_reports from anon, authenticated;
grant select on public.market_profiles, public.market_listings, public.market_reviews to anon, authenticated;
grant select on public.market_versions, public.market_library, public.market_reports to authenticated;
-- Reviewers are added by hand: insert into public.market_reviewers values ('<user id>');
grant select, insert, delete on public.market_reviewers to service_role;

-- ---------------------------------------------------------------------------
-- Files. Paths are "<uid>/<random>.<ext>". There is no update and no delete policy: a file that was
-- reviewed cannot be swapped afterwards. Files nothing refers to are removed by storage-cleanup.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('market-files', 'market-files', false, 10 * 1024 * 1024, null),
  ('market-pictures', 'market-pictures', true, 1024 * 1024, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.market_has_room()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)
    < (public.market_limits() ->> 'storage_bytes')::bigint
  from storage.objects o
  where o.bucket_id in ('market-files', 'market-pictures')
    and (storage.foldername(o.name))[1] = auth.uid()::text
    and not exists (
      select 1 from public.storage_cleanup_queue q where q.bucket_id = o.bucket_id and q.name = o.name
    );
$$;

create or replace function public.market_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.market_downloads d
    where d.user_id = auth.uid() and d.file_path = p_name and d.created_at > now() - interval '10 minutes'
  ) or (public.market_is_reviewer() and exists (
    select 1 from public.market_versions v where v.file_path = p_name and v.state <> 'draft'
  ));
$$;

create policy "market: owner reads" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('market-files', 'market-pictures')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "market-files: downloads and reviewers" on storage.objects
  for select to authenticated
  using (bucket_id = 'market-files' and public.market_file_readable(name));
create policy "market: owner uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('market-files', 'market-pictures')
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9-]{8,64}\.(cirku|cirkupart|png|jpg|webp)$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.market_has_room()
  );

-- ---------------------------------------------------------------------------
-- Cleanup of files nothing refers to (extends ADR-039)
-- ---------------------------------------------------------------------------
alter table public.storage_cleanup_queue
  drop constraint storage_cleanup_queue_bucket_id_check,
  add constraint storage_cleanup_queue_bucket_id_check
    check (bucket_id in ('models', 'thumbnails', 'parts', 'market-files', 'market-pictures'));

create or replace function public.enqueue_storage_cleanup(p_bucket text, p_name text, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.storage_cleanup_queue (bucket_id, name, owner_id, reason)
  select p_bucket, p_name, split_part(p_name, '/', 1)::uuid, p_reason
  where p_bucket in ('models', 'thumbnails', 'parts', 'market-files', 'market-pictures')
    and p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'
  on conflict (bucket_id, name) do nothing;
$$;

create or replace function public.storage_object_is_referenced(p_bucket text, p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  begin
    v_owner := split_part(p_name, '/', 1)::uuid;
  exception when invalid_text_representation then
    return true; -- not in a user folder: never ours to delete
  end;
  if p_bucket = 'models' then
    return exists (
      select 1
      from public.project_versions v
      join public.projects p on p.id = v.project_id
      where p.owner_id = v_owner
        and strpos(v.document::text, '"cirku-asset:models/' || p_name || '"') > 0
    );
  elsif p_bucket = 'thumbnails' then
    return exists (
      select 1 from public.projects p
      where p.owner_id = v_owner
        and (p.thumbnail_path = p_name or p.owner_id::text || '/' || p.id::text || '.png' = p_name)
    );
  elsif p_bucket = 'parts' then
    return exists (
      select 1 from public.custom_parts c
      where c.owner_id = v_owner and c.storage_path = 'parts/' || p_name
    );
  elsif p_bucket in ('market-files', 'market-pictures') then
    return exists (
      select 1 from public.market_listings l
      where l.owner_id = v_owner and (l.file_path = p_name or p_name = any (l.pictures))
    ) or exists (
      select 1 from public.market_versions v
      join public.market_listings l on l.id = v.listing_id
      where l.owner_id = v_owner and (v.file_path = p_name or p_name = any (v.pictures))
    );
  end if;
  return true;
end;
$$;

create or replace function public.storage_cleanup_enqueue_orphans(
  p_owner uuid default null,
  p_grace interval default interval '1 day'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.storage_cleanup_queue (bucket_id, name, owner_id, reason)
  select o.bucket_id, o.name, split_part(o.name, '/', 1)::uuid, 'unreferenced'
  from storage.objects o
  where o.bucket_id in ('models', 'thumbnails', 'parts', 'market-files', 'market-pictures')
    and o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'
    and (p_owner is null or split_part(o.name, '/', 1) = p_owner::text)
    and coalesce(o.updated_at, o.created_at) < now() - p_grace
    and not public.storage_object_is_referenced(o.bucket_id, o.name)
  on conflict (bucket_id, name) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- A deleted or changed submission may leave files behind. The cleanup re-checks each one, so files
-- the listing still uses are kept.
create or replace function public.market_queue_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if tg_op = 'DELETE' or new.file_path is distinct from old.file_path then
    perform public.enqueue_storage_cleanup('market-files', old.file_path, 'market file replaced');
  end if;
  foreach v_name in array old.pictures loop
    if tg_op = 'DELETE' or not (v_name = any (new.pictures)) then
      perform public.enqueue_storage_cleanup('market-pictures', v_name, 'market picture replaced');
    end if;
  end loop;
  return null;
end;
$$;

create trigger market_versions_queue_files
after delete or update of file_path, pictures on public.market_versions
for each row execute function public.market_queue_files();
create trigger market_listings_queue_files
after delete or update of file_path, pictures on public.market_listings
for each row execute function public.market_queue_files();

-- ---------------------------------------------------------------------------
-- Helpers (not callable by clients)
-- ---------------------------------------------------------------------------
create or replace function public.market_uid()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'market:not_signed_in:Sign in first.' using errcode = '28000';
  end if;
  return auth.uid();
end;
$$;

-- Listings that use up a place: live, or with a submission in review.
create or replace function public.market_places_used(p_owner uuid, p_except uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.market_listings l
  where l.owner_id = p_owner and l.id is distinct from p_except and l.status <> 'removed'
    and (l.status = 'live' or exists (
      select 1 from public.market_versions v where v.listing_id = l.id and v.state = 'review'
    ));
$$;

create or replace function public.market_check_place(p_owner uuid, p_listing uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_limit integer := (public.market_limits() ->> 'live_listings')::integer;
begin
  if public.market_places_used(p_owner, p_listing) >= v_limit then
    raise exception 'limit:live_listings:You have % of % free listings. Take one down first.', v_limit, v_limit
      using errcode = '54000';
  end if;
end;
$$;

-- The caller's own uploaded file: exists, within the size limit and not being cleaned up.
create or replace function public.market_check_object(p_owner uuid, p_bucket text, p_name text, p_max bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_size bigint;
begin
  select (o.metadata ->> 'size')::bigint into v_size
  from storage.objects o
  where o.bucket_id = p_bucket and o.name = p_name and split_part(o.name, '/', 1) = p_owner::text;
  if v_size is null then
    raise exception 'market:no_file:Upload the file first.' using errcode = '22023';
  end if;
  if v_size > p_max then
    raise exception 'limit:file_bytes:This file is too big (max % MB).', p_max / 1048576 using errcode = '54000';
  end if;
  delete from public.storage_cleanup_queue q
  where q.bucket_id = p_bucket and q.name = p_name and q.state = 'pending';
  if exists (select 1 from public.storage_cleanup_queue q where q.bucket_id = p_bucket and q.name = p_name) then
    raise exception 'market:no_file:Upload the file again.' using errcode = '55006';
  end if;
  return v_size;
end;
$$;

-- Locks the listing and checks that the caller owns it.
create or replace function public.market_own_listing(p_listing uuid)
returns public.market_listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
  v_row public.market_listings%rowtype;
begin
  perform public.storage_owner_lock(v_uid);
  select * into v_row from public.market_listings l where l.id = p_listing and l.owner_id = v_uid for update;
  if not found then
    raise exception 'market:not_found:This listing does not exist.' using errcode = '42501';
  end if;
  if v_row.status = 'removed' then
    raise exception 'market:removed:Cirku took this listing down, so it cannot be changed.' using errcode = '42501';
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Makers
-- ---------------------------------------------------------------------------
create or replace function public.market_save_profile(p_name text, p_bio text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if char_length(v_name) not between 2 and 60 then
    raise exception 'market:name:Use a name of 2 to 60 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_bio, '')) > 300 then
    raise exception 'market:bio:The introduction can have up to 300 characters.' using errcode = '22023';
  end if;
  if v_name ~* 'cirku' and not exists (
    select 1 from public.market_profiles m where m.id = v_uid and m.official
  ) then
    raise exception 'market:name:Names with "Cirku" are kept for Cirku itself.' using errcode = '22023';
  end if;
  insert into public.market_profiles (id, name, bio)
  values (v_uid, v_name, btrim(coalesce(p_bio, '')))
  on conflict (id) do update set name = excluded.name, bio = excluded.bio;
exception when unique_violation then
  raise exception 'market:name:Someone else already uses this name.' using errcode = '23505';
end;
$$;

-- Saves a submission. p_listing null = new listing. Fields that are missing keep their value.
-- { kind, title, description, licence, pictures, boards, summary, declarations, min_app_version, file_path }
create or replace function public.market_save_draft(p_listing uuid, p_fields jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
  v_limits jsonb := public.market_limits();
  v_listing public.market_listings%rowtype;
  v_version public.market_versions%rowtype;
  v_picture text;
begin
  if not exists (select 1 from public.market_profiles m where m.id = v_uid) then
    raise exception 'market:no_profile:Choose the name people will see first.' using errcode = '22023';
  end if;

  if p_listing is null then
    perform public.storage_owner_lock(v_uid);
    if (select count(*) from public.market_listings l where l.owner_id = v_uid)
       >= (v_limits ->> 'total_listings')::integer then
      raise exception 'limit:total_listings:You have many drafts and old listings. Delete some first.'
        using errcode = '54000';
    end if;
    if p_fields ->> 'file_path' is null or p_fields ->> 'kind' is null then
      raise exception 'market:no_file:Publish from the Cirku app to start a listing.' using errcode = '22023';
    end if;
    insert into public.market_listings (owner_id, kind)
    values (v_uid, (p_fields ->> 'kind')::public.market_kind)
    returning * into v_listing;
    v_version.number := 1;
  else
    v_listing := public.market_own_listing(p_listing);
    select * into v_version from public.market_versions v
    where v.listing_id = p_listing order by v.number desc limit 1;
    if v_version.state = 'review' then
      raise exception 'market:in_review:This is being reviewed. Cancel the review to change it.'
        using errcode = '55006';
    end if;
    if v_version.state = 'approved' then
      v_version.number := v_version.number + 1; -- an update: a new submission beside the live one
    end if;
  end if;

  if p_fields ? 'file_path' then
    v_version.file_path := p_fields ->> 'file_path';
  end if;
  v_version.file_bytes := public.market_check_object(
    v_uid, 'market-files', v_version.file_path, (v_limits ->> 'file_bytes')::bigint);
  if (v_listing.kind = 'part') <> (v_version.file_path like '%.cirkupart') then
    raise exception 'market:wrong_file:This file does not fit this kind of listing.' using errcode = '22023';
  end if;

  if p_fields ? 'title' then v_version.title := btrim(p_fields ->> 'title'); end if;
  if p_fields ? 'description' then v_version.description := btrim(p_fields ->> 'description'); end if;
  if p_fields ? 'licence' then v_version.licence := p_fields ->> 'licence'; end if;
  if p_fields ? 'summary' then v_version.summary := p_fields -> 'summary'; end if;
  if p_fields ? 'declarations' then v_version.declarations := p_fields -> 'declarations'; end if;
  if p_fields ? 'min_app_version' then v_version.min_app_version := p_fields ->> 'min_app_version'; end if;
  if p_fields ? 'boards' then
    v_version.boards := array(select left(x, 60) from jsonb_array_elements_text(p_fields -> 'boards') x limit 10);
  end if;
  if p_fields ? 'pictures' then
    v_version.pictures := array(select x from jsonb_array_elements_text(p_fields -> 'pictures') x);
    if cardinality(v_version.pictures) > (v_limits ->> 'pictures')::integer then
      raise exception 'limit:pictures:A listing can have up to % pictures.', v_limits ->> 'pictures'
        using errcode = '54000';
    end if;
    foreach v_picture in array v_version.pictures loop
      perform public.market_check_object(
        v_uid, 'market-pictures', v_picture, (v_limits ->> 'picture_bytes')::bigint);
    end loop;
  end if;

  insert into public.market_versions (
    listing_id, number, title, description, licence, pictures, boards, summary, declarations,
    min_app_version, file_path, file_bytes
  ) values (
    v_listing.id, v_version.number, coalesce(v_version.title, ''), coalesce(v_version.description, ''),
    v_version.licence, coalesce(v_version.pictures, '{}'), coalesce(v_version.boards, '{}'),
    coalesce(v_version.summary, '{}'), coalesce(v_version.declarations, '[]'),
    v_version.min_app_version, v_version.file_path, v_version.file_bytes
  )
  on conflict (listing_id, number) do update set
    title = excluded.title, description = excluded.description, licence = excluded.licence,
    pictures = excluded.pictures, boards = excluded.boards, summary = excluded.summary,
    declarations = excluded.declarations, min_app_version = excluded.min_app_version,
    file_path = excluded.file_path, file_bytes = excluded.file_bytes;
  return v_listing.id;
end;
$$;

create or replace function public.market_submit(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.market_listings%rowtype := public.market_own_listing(p_listing);
  v_version public.market_versions%rowtype;
begin
  select * into v_version from public.market_versions v
  where v.listing_id = p_listing order by v.number desc limit 1;
  if v_version.state not in ('draft', 'changes', 'rejected') then
    raise exception 'market:nothing_to_send:There is nothing new to send.' using errcode = '22023';
  end if;
  if char_length(v_version.title) < 3 then
    raise exception 'market:title:Give it a title.' using errcode = '22023';
  end if;
  if char_length(v_version.description) < 20 then
    raise exception 'market:description:Describe what it does and how to try it.' using errcode = '22023';
  end if;
  if v_version.licence is null then
    raise exception 'market:licence:Choose what people may do with it.' using errcode = '22023';
  end if;
  if cardinality(v_version.pictures) = 0 then
    raise exception 'market:pictures:Add at least one picture.' using errcode = '22023';
  end if;
  perform public.market_check_place(v_listing.owner_id, p_listing);
  update public.market_versions set state = 'review', submitted_at = now() where id = v_version.id;
end;
$$;

create or replace function public.market_cancel_review(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.market_own_listing(p_listing);
  update public.market_versions set state = 'draft' where listing_id = p_listing and state = 'review';
end;
$$;

create or replace function public.market_take_down(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.market_own_listing(p_listing);
  update public.market_versions set state = 'draft' where listing_id = p_listing and state = 'review';
  update public.market_listings set status = 'down' where id = p_listing and status = 'live';
end;
$$;

-- Puts a taken-down listing back. Its content was approved before, so it needs no new review.
create or replace function public.market_restore(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.market_listings%rowtype := public.market_own_listing(p_listing);
begin
  if v_listing.status <> 'down' then
    raise exception 'market:not_down:This listing was not taken down.' using errcode = '22023';
  end if;
  perform public.market_check_place(v_listing.owner_id, p_listing);
  update public.market_listings set status = 'live' where id = p_listing;
end;
$$;

-- Deleting is only for listings nobody got; others can be taken down, so people keep what they got.
create or replace function public.market_delete(p_listing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.market_own_listing(p_listing);
  if exists (select 1 from public.market_library m where m.listing_id = p_listing) then
    raise exception 'market:in_use:People already got this. You can take it down instead.' using errcode = '55006';
  end if;
  delete from public.market_listings where id = p_listing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Getting items
-- ---------------------------------------------------------------------------
-- Adds the listing to the caller's library and lets them download its file for 10 minutes.
create or replace function public.market_get(p_listing uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
  v_listing public.market_listings%rowtype;
  v_limit integer := (public.market_limits() ->> 'downloads_per_day')::integer;
begin
  select * into v_listing from public.market_listings l where l.id = p_listing;
  if not found or v_listing.version = 0 or v_listing.status = 'removed'
     or (v_listing.status <> 'live' and v_listing.owner_id <> v_uid and not public.market_has(p_listing)) then
    raise exception 'market:not_found:This item is not on the marketplace any more.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cirku-market-get:' || v_uid::text, 0));
  if (
    select count(*) from public.market_downloads d
    where d.user_id = v_uid and d.created_at > now() - interval '24 hours'
  ) >= v_limit then
    raise exception 'limit:downloads_per_day:You got % items today. Try again tomorrow.', v_limit
      using errcode = '54000';
  end if;
  delete from public.market_downloads d where d.user_id = v_uid and d.created_at < now() - interval '2 days';
  insert into public.market_downloads (user_id, file_path) values (v_uid, v_listing.file_path);
  if v_listing.owner_id <> v_uid then
    insert into public.market_library as m (user_id, listing_id, version)
    values (v_uid, p_listing, v_listing.version)
    on conflict (user_id, listing_id) do update set version = excluded.version;
    update public.market_listings l
    set got_count = (select count(*) from public.market_library m where m.listing_id = l.id)
    where l.id = p_listing;
  end if;
  return jsonb_build_object(
    'listing_id', v_listing.id, 'kind', v_listing.kind, 'title', v_listing.title,
    'version', v_listing.version, 'file_path', v_listing.file_path, 'file_bytes', v_listing.file_bytes,
    'licence', v_listing.licence
  );
end;
$$;

create or replace function public.market_write_review(p_listing uuid, p_stars integer, p_body text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
begin
  if not public.market_has(p_listing) then
    raise exception 'market:not_yours:Get this item before you review it.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.market_profiles m where m.id = v_uid) then
    raise exception 'market:no_profile:Choose the name people will see first.' using errcode = '22023';
  end if;
  if p_stars is null or p_stars not between 1 and 5 or char_length(coalesce(p_body, '')) > 1000 then
    raise exception 'market:review:Pick 1 to 5 stars and write up to 1000 characters.' using errcode = '22023';
  end if;
  insert into public.market_reviews (listing_id, user_id, stars, body)
  values (p_listing, v_uid, p_stars, btrim(coalesce(p_body, '')))
  on conflict (listing_id, user_id) do update
    set stars = excluded.stars, body = excluded.body, created_at = now();
end;
$$;

create or replace function public.market_delete_review(p_listing uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.market_reviews r where r.listing_id = p_listing and r.user_id = auth.uid();
$$;

create or replace function public.market_count_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing uuid := coalesce(new.listing_id, old.listing_id);
begin
  update public.market_listings l
  set rating_count = r.n, rating_sum = r.s
  from (
    select count(*)::integer as n, coalesce(sum(stars), 0)::integer as s
    from public.market_reviews where listing_id = v_listing
  ) r
  where l.id = v_listing;
  return null;
end;
$$;
create trigger market_reviews_count
after insert or update or delete on public.market_reviews
for each row execute function public.market_count_reviews();

create or replace function public.market_report(p_listing uuid, p_reason text, p_body text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
begin
  if not exists (
    select 1 from public.market_listings l
    where l.id = p_listing and (l.status = 'live' or public.market_has(p_listing))
  ) then
    raise exception 'market:not_found:This item is not on the marketplace any more.' using errcode = '42501';
  end if;
  if (
    select count(*) from public.market_reports r
    where r.reporter_id = v_uid and r.created_at > now() - interval '24 hours'
  ) >= (public.market_limits() ->> 'reports_per_day')::integer then
    raise exception 'limit:reports_per_day:You sent many reports today. Try again tomorrow.' using errcode = '54000';
  end if;
  insert into public.market_reports (listing_id, reporter_id, reason, body)
  values (p_listing, v_uid, p_reason, btrim(coalesce(p_body, '')));
end;
$$;

-- What the account pages need in one call.
create or replace function public.market_me()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'profile', (
      select jsonb_build_object('name', m.name, 'bio', m.bio, 'official', m.official)
      from public.market_profiles m where m.id = auth.uid()
    ),
    'reviewer', public.market_is_reviewer(),
    'places_used', public.market_places_used(auth.uid()),
    'limits', public.market_limits()
  );
$$;

-- ---------------------------------------------------------------------------
-- Reviewers
-- ---------------------------------------------------------------------------
create or replace function public.market_check_reviewer()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.market_is_reviewer() then
    raise exception 'market:not_reviewer:Only Cirku reviewers can do this.' using errcode = '42501';
  end if;
end;
$$;

-- p_decision: approved, changes or rejected.
create or replace function public.market_decide(p_version uuid, p_decision text, p_message text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.market_versions%rowtype;
begin
  perform public.market_check_reviewer();
  if p_decision not in ('approved', 'changes', 'rejected') then
    raise exception 'market:decision:Unknown decision.' using errcode = '22023';
  end if;
  if p_decision <> 'approved' and btrim(coalesce(p_message, '')) = '' then
    raise exception 'market:message:Write a message to the maker.' using errcode = '22023';
  end if;
  -- Lock the listing first, like the maker's functions do.
  perform 1 from public.market_listings l
  where l.id = (select v.listing_id from public.market_versions v where v.id = p_version) for update;
  select * into v_version from public.market_versions v where v.id = p_version for update;
  if not found or v_version.state <> 'review' then
    raise exception 'market:not_in_review:The maker cancelled this, or it was already decided.' using errcode = '55006';
  end if;
  update public.market_versions
  set state = p_decision::public.market_review_state, message = btrim(coalesce(p_message, '')),
      reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_version;
  if p_decision = 'approved' then
    update public.market_listings l set
      status = 'live', version = v_version.number, title = v_version.title,
      description = v_version.description, licence = v_version.licence, pictures = v_version.pictures,
      boards = v_version.boards, summary = v_version.summary, min_app_version = v_version.min_app_version,
      file_path = v_version.file_path, file_bytes = v_version.file_bytes,
      published_at = coalesce(l.published_at, now()), updated_at = now()
    where l.id = v_version.listing_id;
    delete from public.market_versions v
    where v.listing_id = v_version.listing_id and v.number < v_version.number;
  end if;
end;
$$;

-- Cirku takes a listing down (copied work, private data, harmful). Nobody can download it any more.
create or replace function public.market_remove(p_listing uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.market_check_reviewer();
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'market:message:Write a message to the maker.' using errcode = '22023';
  end if;
  update public.market_listings set status = 'removed', removed_reason = left(btrim(p_reason), 1000)
  where id = p_listing;
  update public.market_versions
  set state = 'rejected', message = left(btrim(p_reason), 1000), reviewed_at = now(), reviewed_by = auth.uid()
  where listing_id = p_listing and state = 'review';
  update public.market_reports set resolved_at = now() where listing_id = p_listing and resolved_at is null;
  delete from public.market_downloads d
  using public.market_listings l where l.id = p_listing and d.file_path = l.file_path;
end;
$$;

create or replace function public.market_resolve_report(p_report uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.market_check_reviewer();
  update public.market_reports set resolved_at = now() where id = p_report and resolved_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: closed by default, then only what each role needs
-- ---------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'market\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;

-- Used inside policies.
grant execute on function public.market_is_reviewer(), public.market_owns(uuid), public.market_has(uuid),
  public.market_has_room(), public.market_file_readable(text), public.market_limits() to authenticated;
grant execute on function public.market_limits() to anon;
grant execute on function
  public.market_save_profile(text, text),
  public.market_save_draft(uuid, jsonb),
  public.market_submit(uuid),
  public.market_cancel_review(uuid),
  public.market_take_down(uuid),
  public.market_restore(uuid),
  public.market_delete(uuid),
  public.market_get(uuid),
  public.market_write_review(uuid, integer, text),
  public.market_delete_review(uuid),
  public.market_report(uuid, text, text),
  public.market_me(),
  public.market_decide(uuid, text, text),
  public.market_remove(uuid, text),
  public.market_resolve_report(uuid)
  to authenticated;
