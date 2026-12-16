-- Cirku Phase 4.7: rate limits and size caps (numbers in public.cirku_limits(); placeholders).
-- Errors raised as 'limit:<name>:<message>' are shown to the user as is.

-- At most N new share links per user per 24 hours. Switching an existing link back on is free.
create or replace function public.create_share_link(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.share_links%rowtype;
  v_limit integer := (public.cirku_limits() ->> 'share_links_per_day')::integer;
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
    if (
      select count(*) from public.share_links
      where created_by = v_uid and created_at > now() - interval '24 hours'
    ) >= v_limit then
      raise exception 'limit:share_links_per_day:You''ve made many share links today, try again tomorrow.'
        using errcode = '54000';
    end if;
    insert into public.share_links (slug, project_id, created_by)
    values (public.random_slug(12), p_project_id, v_uid)
    returning * into v_link;
  end if;

  return jsonb_build_object('slug', v_link.slug, 'enabled', v_link.revoked_at is null);
end;
$$;

-- Uploads stop when the user's cloud storage is full. (Per-file caps are the bucket limits.)
create or replace function public.storage_has_room()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.storage_used() < (public.cirku_limits() ->> 'storage_bytes')::bigint;
$$;

revoke execute on function public.storage_has_room() from anon, public;
grant execute on function public.storage_has_room() to authenticated;

drop policy "models: owner uploads" on storage.objects;
create policy "models: owner uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'models'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_has_room()
  );

drop policy "thumbnails: owner uploads" on storage.objects;
create policy "thumbnails: owner uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'thumbnails'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_has_room()
  );
