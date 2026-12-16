-- Cirku Phase 4.5: share links.
-- One link per project (stable slug). Switching sharing off sets revoked_at; on again clears it.
-- Readers never list share_links: they call get_share_info / get_share_document with the slug.

create or replace function public.random_slug(p_length integer default 12)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  bytes bytea := extensions.gen_random_bytes(p_length);
  out text := '';
begin
  for i in 0 .. p_length - 1 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return out;
end;
$$;

create or replace function public.create_share_link(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.share_links%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to share projects.' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.projects p
    where p.id = p_project_id and p.owner_id = v_uid and p.current_version_id is not null
  ) then
    raise exception 'Only a synced project you own can be shared.' using errcode = '42501';
  end if;

  select * into v_link from public.share_links
  where project_id = p_project_id and version_id is null
  order by created_at
  limit 1;

  if found then
    if v_link.revoked_at is not null then
      update public.share_links set revoked_at = null where slug = v_link.slug
      returning * into v_link;
    end if;
  else
    insert into public.share_links (slug, project_id, created_by)
    values (public.random_slug(12), p_project_id, v_uid)
    returning * into v_link;
  end if;

  return jsonb_build_object('slug', v_link.slug, 'enabled', v_link.revoked_at is null);
end;
$$;

-- Landing page and app: who shared what (no document). Null when the link is off or unknown.
create or replace function public.get_share_info(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', s.slug,
    'title', p.title,
    'owner_name', coalesce(nullif(pr.display_name, ''), 'A Cirku user'),
    'thumbnail_path', p.thumbnail_path,
    'updated_at', p.updated_at
  )
  from public.share_links s
  join public.projects p on p.id = s.project_id
  left join public.profiles pr on pr.id = p.owner_id
  where s.slug = p_slug
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now());
$$;

-- The shared document (current version, or the pinned one). Its binaries are refs that the
-- share Edge Function turns into short-lived signed URLs.
create or replace function public.get_share_document(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.get_share_info(p_slug) || jsonb_build_object('document', v.document)
  from public.share_links s
  join public.projects p on p.id = s.project_id
  join public.project_versions v on v.id = coalesce(s.version_id, p.current_version_id)
  where s.slug = p_slug
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now());
$$;

revoke execute on function public.random_slug(integer) from anon, authenticated, public;
revoke execute on function public.create_share_link(uuid) from anon, public;
grant execute on function public.create_share_link(uuid) to authenticated;
grant execute on function public.get_share_info(text) to anon, authenticated;
grant execute on function public.get_share_document(text) to anon, authenticated;
