-- Updating an uploaded custom part (Accounts and Cloud v1 section D, ADR-040).
-- Each uploaded package is stored under its content hash: parts/<uid>/<part_id>/<sha256>.cirkupart.
-- "Upload new version" uploads the new file first, then points the custom_parts row at it. The
-- old path is queued by custom_parts_queue_file (ADR-039) and removed by storage-cleanup only once
-- no custom_parts row of the owner refers to it. Projects are not affected: they keep their own
-- embedded copy of every part they use (in the cloud, a content-addressed file in `models`).
-- Rows uploaded before this migration keep parts/<uid>/<part_id>.cirkupart and a null hash until
-- their next upload.

alter table public.custom_parts
  add column content_sha256 text
    check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$');

comment on column public.custom_parts.content_sha256 is
  'SHA-256 (hex) of the uploaded .cirkupart; the app compares it with the local package to show "Changed"';
comment on column public.custom_parts.storage_path is
  'parts/<owner uid>/<part_id>/<sha256>.cirkupart (older uploads: parts/<owner uid>/<part_id>.cirkupart)';

-- A new package (size, version, hash or path) counts towards the daily upload limit; visibility or
-- name changes do not.
create or replace function public.count_part_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := (public.cirku_limits() ->> 'part_uploads_per_day')::integer;
begin
  if tg_op = 'UPDATE' and new.size_bytes = old.size_bytes
     and new.version is not distinct from old.version
     and new.content_sha256 is not distinct from old.content_sha256
     and new.storage_path is not distinct from old.storage_path then
    return new;
  end if;
  if (
    select count(*) from public.part_upload_events e
    where e.owner_id = new.owner_id and e.created_at > now() - interval '24 hours'
  ) >= v_limit then
    raise exception 'limit:part_uploads_per_day:You''ve uploaded many parts today, try again tomorrow.'
      using errcode = '54000';
  end if;
  insert into public.part_upload_events (owner_id) values (new.owner_id);
  return new;
end;
$$;

-- Same as before plus content_sha256, so a link always resolves to the current version.
create or replace function public.get_shared_part(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id,
    'part_id', c.part_id,
    'name', c.name,
    'visibility', c.visibility,
    'version', c.version,
    'licence', c.licence,
    'source', c.source,
    'verified', c.verified,
    'storage_path', c.storage_path,
    'content_sha256', c.content_sha256,
    'owner_name', coalesce(nullif(pr.display_name, ''), 'A Cirku user')
  )
  from public.custom_parts c
  left join public.profiles pr on pr.id = c.owner_id
  where c.id = p_id and c.visibility in ('public', 'unlisted');
$$;

revoke execute on function public.get_shared_part(uuid) from public;
grant execute on function public.get_shared_part(uuid) to anon, authenticated;
