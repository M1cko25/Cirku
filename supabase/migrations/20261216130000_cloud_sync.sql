-- Cirku Phase 4.3: cloud save and sync.
-- save_project_version() stores a new version atomically and reports conflicts: the caller passes
-- the version it last synced (base); if the cloud moved on since, nothing is written unless forced.

create or replace function public.storage_used()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce((
      select sum(v.size_bytes)
      from public.project_versions v
      join public.projects p on p.id = v.project_id
      where p.owner_id = auth.uid()
    ), 0)
    + coalesce((select sum(a.size_bytes) from public.assets a where a.owner_id = auth.uid()), 0)
    + coalesce((
      select sum(c.size_bytes) from public.custom_parts c where c.owner_id = auth.uid()
    ), 0);
$$;

-- The project behind an active share link (for Remix lineage). Callers cannot list share_links.
create or replace function public.share_link_project(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.project_id from public.share_links s
  where s.slug = p_slug and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now());
$$;

revoke execute on function public.share_link_project(text) from anon, public;
grant execute on function public.share_link_project(text) to authenticated;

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
security invoker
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
begin
  if v_uid is null then
    raise exception 'Sign in to sync projects.' using errcode = '28000';
  end if;
  if v_size > (v_limits ->> 'document_bytes')::bigint then
    raise exception 'limit:document_bytes:This project is too big to sync (max % MB).',
      (v_limits ->> 'document_bytes')::bigint / 1048576 using errcode = '54000';
  end if;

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

  -- Keep the newest N versions (share links pinned to an old version keep it alive).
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
revoke execute on function public.storage_used() from anon, public;
grant execute on function public.storage_used() to authenticated;
grant execute on function public.cirku_limits() to anon, authenticated;
