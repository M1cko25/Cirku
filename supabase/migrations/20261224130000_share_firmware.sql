-- Run button on the shared project page (ADR-113).
-- A browser cannot compile a sketch, so the app compiles on Share and stores one compiled copy per
-- board next to the project. It is replaced on every upload, never versioned. The page runs a board
-- only when `source_hash` still matches the code in the shared document.

create table public.project_firmware (
  project_id uuid not null references public.projects (id) on delete cascade,
  part_instance_id text not null check (char_length(part_instance_id) between 1 and 200),
  -- hashSketchSource() of the board type and the code it was compiled from.
  source_hash text not null check (source_hash ~ '^[0-9a-f]{16}$'),
  -- gzip of the firmware text (Intel HEX, uf2:<base64> or wasm:<base64>), base64.
  data text not null,
  size_bytes integer not null,
  updated_at timestamptz not null default now(),
  primary key (project_id, part_instance_id)
);

-- Closed to the Data API (no policies, no grants): written by save_project_firmware(), read by
-- get_share_document(). Both are security definer functions.
alter table public.project_firmware enable row level security;
revoke all on public.project_firmware from anon, authenticated;
grant select, insert, update, delete on public.project_firmware to service_role;

-- Compiled code counts toward the user's cloud storage.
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
      select sum(f.size_bytes)
      from public.project_firmware f
      join public.projects p on p.id = f.project_id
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

-- Replaces all compiled code of one of the caller's projects.
-- p_boards: { "<part instance id>": { "hash": "<16 hex>", "data": "<base64 gzip>" } }
create or replace function public.save_project_firmware(p_project_id uuid, p_boards jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_max_boards constant integer := 50;
  v_max_bytes constant bigint := 4 * 1024 * 1024; -- per project, compressed
  v_size bigint;
begin
  if v_uid is null then
    raise exception 'Sign in to share projects.' using errcode = '28000';
  end if;
  -- Locks the project, so two uploads cannot mix their boards.
  perform 1 from public.projects where id = p_project_id and owner_id = v_uid for update;
  if not found then
    raise exception 'Only a synced project you own can be shared.' using errcode = '42501';
  end if;
  if p_boards is null or jsonb_typeof(p_boards) <> 'object' then
    raise exception 'Bad firmware list.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(p_boards) b
    where jsonb_typeof(b.value) <> 'object'
      or coalesce(b.value ->> 'hash', '') !~ '^[0-9a-f]{16}$'
      or coalesce(b.value ->> 'data', '') !~ '^[A-Za-z0-9+/]+={0,2}$'
  ) then
    raise exception 'Bad firmware list.' using errcode = '22023';
  end if;

  select coalesce(sum(octet_length(b.value ->> 'data')), 0) into v_size from jsonb_each(p_boards) b;
  if v_size > v_max_bytes or (select count(*) from jsonb_each(p_boards)) > v_max_boards then
    raise exception 'limit:firmware_bytes:The compiled code of this project is too big to run on the web page.'
      using errcode = '54000';
  end if;

  delete from public.project_firmware where project_id = p_project_id;
  if v_size > 0
     and public.storage_used() + v_size > (public.cirku_limits() ->> 'storage_bytes')::bigint then
    raise exception 'limit:storage_bytes:Your cloud storage is full (% MB). Delete old cloud projects to make room.',
      (public.cirku_limits() ->> 'storage_bytes')::bigint / 1048576 using errcode = '54000';
  end if;
  insert into public.project_firmware (project_id, part_instance_id, source_hash, data, size_bytes)
  select p_project_id, b.key, b.value ->> 'hash', b.value ->> 'data', octet_length(b.value ->> 'data')
  from jsonb_each(p_boards) b;
end;
$$;

revoke execute on function public.save_project_firmware(uuid, jsonb) from anon, public;
grant execute on function public.save_project_firmware(uuid, jsonb) to authenticated;

-- The shared document, now with the compiled code. Older apps and pages ignore the extra field.
create or replace function public.get_share_document(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.get_share_info(p_slug) || jsonb_build_object(
    'document', v.document,
    'firmware', coalesce((
      select jsonb_object_agg(
        f.part_instance_id, jsonb_build_object('hash', f.source_hash, 'data', f.data)
      )
      from public.project_firmware f
      where f.project_id = p.id
    ), '{}'::jsonb)
  )
  from public.share_links s
  join public.projects p on p.id = s.project_id
  join public.project_versions v on v.id = coalesce(s.version_id, p.current_version_id)
  where s.slug = p_slug
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now());
$$;
