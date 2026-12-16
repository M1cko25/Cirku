-- Cirku: storage cleanup (ADR-039).
-- When a project, project version, asset row or custom part row is deleted, the files it used are
-- queued here; the `storage-cleanup` Edge Function removes them through the Storage API (Supabase
-- blocks deleting storage.objects rows in SQL). A file is removed only if, at that moment and under a
-- per-owner lock shared with save_project_version, nothing of its owner still refers to it.
-- Queued files stop counting in storage_used() at once, so Settings -> Account is right before the
-- function has run.

-- ---------------------------------------------------------------------------
-- Queue (no client access at all: RLS on, no policies, no grants)
-- ---------------------------------------------------------------------------
create table public.storage_cleanup_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null check (bucket_id in ('models', 'thumbnails', 'parts')),
  name text not null check (name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'),
  -- First folder of `name`. No FK: rows are queued while an account is being deleted.
  owner_id uuid not null,
  reason text not null,
  -- pending: waiting; claimed: the function is removing it (saves may not use it meanwhile).
  state text not null default 'pending' check (state in ('pending', 'claimed')),
  attempts integer not null default 0,
  last_error text,
  enqueued_at timestamptz not null default now(),
  claimed_at timestamptz,
  unique (bucket_id, name)
);

create index storage_cleanup_queue_owner_idx on public.storage_cleanup_queue (owner_id, state);

alter table public.storage_cleanup_queue enable row level security;
revoke all on public.storage_cleanup_queue from anon, authenticated;

-- Serialises cleanup claims with saves of the same owner.
create or replace function public.storage_owner_lock(p_owner uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('cirku-storage:' || p_owner::text, 0));
$$;

create or replace function public.enqueue_storage_cleanup(p_bucket text, p_name text, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.storage_cleanup_queue (bucket_id, name, owner_id, reason)
  select p_bucket, p_name, split_part(p_name, '/', 1)::uuid, p_reason
  where p_bucket in ('models', 'thumbnails', 'parts')
    and p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'
  on conflict (bucket_id, name) do nothing;
$$;

-- `cirku-asset:<bucket>/<name>` refs inside a cloud document (ADR-035).
create or replace function public.cloud_asset_refs(p_document jsonb)
returns table (bucket_id text, name text)
language sql
immutable
set search_path = ''
as $$
  select distinct m[1], m[2]
  from regexp_matches(coalesce(p_document, '{}'::jsonb)::text, 'cirku-asset:([a-z0-9_-]+)/([^"\\]+)', 'g') as m;
$$;

-- Is the object still used by its owner? Only the owner's own rows count, so nobody else can keep a
-- file alive (or make it look unused).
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
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers that queue files
-- ---------------------------------------------------------------------------
create or replace function public.queue_version_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in select * from public.cloud_asset_refs(old.document) loop
    perform public.enqueue_storage_cleanup(r.bucket_id, r.name, 'version deleted');
  end loop;
  return null;
end;
$$;

create trigger project_versions_queue_files
after delete on public.project_versions
for each row execute function public.queue_version_files();

create or replace function public.queue_project_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.enqueue_storage_cleanup(
    'thumbnails', old.owner_id::text || '/' || old.id::text || '.png', 'project deleted');
  if old.thumbnail_path is not null then
    perform public.enqueue_storage_cleanup('thumbnails', old.thumbnail_path, 'project deleted');
  end if;
  return null;
end;
$$;

create trigger projects_queue_files
after delete on public.projects
for each row execute function public.queue_project_files();

create or replace function public.queue_asset_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.enqueue_storage_cleanup(
    split_part(old.storage_path, '/', 1),
    substr(old.storage_path, length(split_part(old.storage_path, '/', 1)) + 2),
    'asset deleted');
  return null;
end;
$$;

create trigger assets_queue_file
after delete on public.assets
for each row execute function public.queue_asset_file();

create or replace function public.queue_custom_part_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.storage_path is not null
     and (tg_op = 'DELETE' or new.storage_path is distinct from old.storage_path) then
    perform public.enqueue_storage_cleanup('parts', substr(old.storage_path, 7), 'part deleted');
  end if;
  return null;
end;
$$;

create trigger custom_parts_queue_file
after delete or update of storage_path on public.custom_parts
for each row execute function public.queue_custom_part_file();

-- While the function is removing a part file, the same path cannot be uploaded again (the app writes
-- the row before the bytes, so it gets "try again" and nothing is lost).
create or replace function public.block_claimed_part_path()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.storage_path is not null and exists (
    select 1 from public.storage_cleanup_queue q
    where q.bucket_id = 'parts' and 'parts/' || q.name = new.storage_path and q.state = 'claimed'
  ) then
    raise exception 'This part is being removed from the cloud. Try again in a moment.'
      using errcode = '55006';
  end if;
  -- Used again: no longer a cleanup candidate.
  delete from public.storage_cleanup_queue q
  where q.bucket_id = 'parts' and 'parts/' || q.name = new.storage_path and q.state = 'pending';
  return new;
end;
$$;

create trigger custom_parts_block_claimed_path
before insert or update of storage_path on public.custom_parts
for each row execute function public.block_claimed_part_path();

-- ---------------------------------------------------------------------------
-- Saves: only your own, existing files; never a file being removed
-- ---------------------------------------------------------------------------
create or replace function public.save_project_version(
  p_local_id uuid,
  p_title text,
  p_document jsonb,
  p_device_name text,
  p_base_version_id uuid default null,
  p_force boolean default false,
  p_remixed_from_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limits jsonb := public.cirku_limits();
  v_size integer := octet_length(p_document::text);
  v_project public.projects%rowtype;
  v_current public.project_versions%rowtype;
  v_version_id uuid;
  v_created timestamptz;
  v_remixed_from uuid;
  v_ref record;
begin
  if v_uid is null then
    raise exception 'Sign in to sync projects.' using errcode = '28000';
  end if;
  if v_size > (v_limits ->> 'document_bytes')::bigint then
    raise exception 'limit:document_bytes:This project is too big to sync (max % MB).',
      (v_limits ->> 'document_bytes')::bigint / 1048576 using errcode = '54000';
  end if;

  -- Same lock as storage_cleanup_claim(): a file is either still referenced when cleanup looks at
  -- it, or this save sees it is being removed and asks the app to upload it again.
  perform public.storage_owner_lock(v_uid);
  for v_ref in select * from public.cloud_asset_refs(p_document) loop
    if v_ref.bucket_id <> 'models' or split_part(v_ref.name, '/', 1) <> v_uid::text then
      raise exception 'This project refers to a file that is not yours.' using errcode = '42501';
    end if;
    if not exists (
         select 1 from storage.objects o where o.bucket_id = 'models' and o.name = v_ref.name)
       or exists (
         select 1 from public.storage_cleanup_queue q
         where q.bucket_id = 'models' and q.name = v_ref.name and q.state = 'claimed') then
      raise exception 'asset_missing:%', v_ref.name using errcode = 'P0002';
    end if;
    delete from public.storage_cleanup_queue q
    where q.bucket_id = 'models' and q.name = v_ref.name and q.state = 'pending';
  end loop;

  select * into v_project from public.projects
  where owner_id = v_uid and local_id = p_local_id
  for update;

  if found and v_project.current_version_id is not null
     and v_project.current_version_id is distinct from p_base_version_id
     and not p_force then
    select * into v_current from public.project_versions where id = v_project.current_version_id;
    return jsonb_build_object(
      'status', 'conflict',
      'project_id', v_project.id,
      'current_version_id', v_current.id,
      'device_name', v_current.device_name,
      'created_at', v_current.created_at
    );
  end if;

  if public.storage_used() + v_size > (v_limits ->> 'storage_bytes')::bigint then
    raise exception 'limit:storage_bytes:Your cloud storage is full (% MB). Delete old cloud projects to make room.',
      (v_limits ->> 'storage_bytes')::bigint / 1048576 using errcode = '54000';
  end if;

  if not found then
    if p_remixed_from_slug is not null then
      v_remixed_from := public.share_link_project(p_remixed_from_slug);
    end if;
    insert into public.projects (owner_id, local_id, title, remixed_from_id)
    values (v_uid, p_local_id, left(coalesce(nullif(trim(p_title), ''), 'Untitled'), 200), v_remixed_from)
    returning * into v_project;
  end if;

  insert into public.project_versions (project_id, document, created_by, device_name, size_bytes)
  values (v_project.id, p_document, v_uid, left(p_device_name, 100), v_size)
  returning id, created_at into v_version_id, v_created;

  update public.projects
  set current_version_id = v_version_id,
      title = left(coalesce(nullif(trim(p_title), ''), title), 200),
      size_bytes = v_size
  where id = v_project.id;

  -- Keep the newest N versions (share links pinned to an old version keep it alive). Their files are
  -- queued by the project_versions trigger and removed only if no kept version uses them.
  delete from public.project_versions v
  where v.project_id = v_project.id
    and v.id <> v_version_id
    and not exists (select 1 from public.share_links s where s.version_id = v.id)
    and v.id not in (
      select id from public.project_versions
      where project_id = v_project.id
      order by created_at desc
      limit (v_limits ->> 'versions_kept')::integer
    );

  return jsonb_build_object(
    'status', 'ok',
    'project_id', v_project.id,
    'version_id', v_version_id,
    'created_at', v_created
  );
end;
$$;

revoke execute on function public.save_project_version(uuid, text, jsonb, text, uuid, boolean, text) from anon, public;
grant execute on function public.save_project_version(uuid, text, jsonb, text, uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage used: files waiting for removal no longer count
-- ---------------------------------------------------------------------------
create or replace function public.storage_used()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((
      select sum(v.size_bytes)
      from public.project_versions v
      join public.projects p on p.id = v.project_id
      where p.owner_id = auth.uid()
    ), 0)
    + coalesce((
      select sum(coalesce((o.metadata ->> 'size')::bigint, 0))
      from storage.objects o
      where o.bucket_id in ('models', 'thumbnails', 'parts')
        and (storage.foldername(o.name))[1] = auth.uid()::text
        and not exists (
          select 1 from public.storage_cleanup_queue q
          where q.bucket_id = o.bucket_id and q.name = o.name
        )
    ), 0);
$$;

-- ---------------------------------------------------------------------------
-- Worker functions: service role only (called by the storage-cleanup Edge Function)
-- ---------------------------------------------------------------------------

-- Files in user folders that nothing refers to and that have not changed for p_grace (uploads whose
-- save never happened, thumbnails of projects deleted before this migration, ...).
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
  where o.bucket_id in ('models', 'thumbnails', 'parts')
    and o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'
    and (p_owner is null or split_part(o.name, '/', 1) = p_owner::text)
    and coalesce(o.updated_at, o.created_at) < now() - p_grace
    and not public.storage_object_is_referenced(o.bucket_id, o.name)
  on conflict (bucket_id, name) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Claims files to remove. Each is re-checked under the owner's lock: still referenced -> dropped from
-- the queue; otherwise marked claimed (saves now refuse it until it is gone). Claims older than
-- 10 minutes (a crashed run) are taken again.
create or replace function public.storage_cleanup_claim(p_owner uuid default null, p_limit integer default 200)
returns table (queue_id bigint, bucket text, object_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select q.id, q.bucket_id, q.name, q.owner_id
    from public.storage_cleanup_queue q
    where (p_owner is null or q.owner_id = p_owner)
      and (q.state = 'pending' or q.claimed_at < now() - interval '10 minutes')
      and q.attempts < 10
    order by q.enqueued_at
    limit p_limit
    for update skip locked
  loop
    perform public.storage_owner_lock(r.owner_id);
    if public.storage_object_is_referenced(r.bucket_id, r.name) then
      delete from public.storage_cleanup_queue where id = r.id;
    else
      update public.storage_cleanup_queue set state = 'claimed', claimed_at = now() where id = r.id;
      queue_id := r.id;
      bucket := r.bucket_id;
      object_name := r.name;
      return next;
    end if;
  end loop;
end;
$$;

-- After the Storage API call: removed files leave the queue (and their "uploaded" asset row, unless
-- the file was uploaded again meanwhile); failed ones go back to pending.
create or replace function public.storage_cleanup_finish(p_done bigint[], p_failed jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.assets a
  using public.storage_cleanup_queue q
  where q.id = any (p_done)
    and a.storage_path = q.bucket_id || '/' || q.name
    and not exists (select 1 from storage.objects o where o.bucket_id = q.bucket_id and o.name = q.name);
  delete from public.storage_cleanup_queue where id = any (p_done);
  update public.storage_cleanup_queue q
  set state = 'pending', claimed_at = null, attempts = q.attempts + 1, last_error = left(f.error, 500)
  from jsonb_to_recordset(p_failed) as f (id bigint, error text)
  where q.id = f.id;
end;
$$;

-- Owner of a shared project, for the share function (signs only files in the owner's folder).
create or replace function public.share_owner(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.owner_id
  from public.share_links s
  join public.projects p on p.id = s.project_id
  where s.slug = p_slug and s.revoked_at is null and (s.expires_at is null or s.expires_at > now());
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.storage_owner_lock(uuid)',
    'public.enqueue_storage_cleanup(text, text, text)',
    'public.storage_object_is_referenced(text, text)',
    'public.queue_version_files()',
    'public.queue_project_files()',
    'public.queue_asset_file()',
    'public.queue_custom_part_file()',
    'public.block_claimed_part_path()',
    'public.storage_cleanup_enqueue_orphans(uuid, interval)',
    'public.storage_cleanup_claim(uuid, integer)',
    'public.storage_cleanup_finish(bigint[], jsonb)',
    'public.share_owner(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.storage_cleanup_enqueue_orphans(uuid, interval)',
    'public.storage_cleanup_claim(uuid, integer)',
    'public.storage_cleanup_finish(bigint[], jsonb)',
    'public.share_owner(text)'
  ] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
