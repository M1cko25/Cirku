-- Cirku Phase 4.9: opt-in upload of custom parts.
-- "Only me" (default) stays local: no row, no object. The other choices upload the .cirkupart to
-- parts/<uid>/<part_id>.cirkupart and keep a custom_parts row with its visibility:
--   private  = in my cloud only, unlisted = anyone with the link (by id), public = listed.

alter table public.custom_parts
  add column verified boolean not null default false;

comment on column public.custom_parts.storage_path is
  'parts/<owner uid>/<part_id>.cirkupart (bucket name first, like assets.storage_path)';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('parts', 'parts', false, 20 * 1024 * 1024, null)
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit;

-- Is this parts object shared (public or unlisted)? Security definer so unlisted rows, which
-- other users cannot list, still allow a download by exact path.
create or replace function public.part_object_is_shared(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.custom_parts c
    where c.storage_path = 'parts/' || p_name and c.visibility in ('public', 'unlisted')
  );
$$;

revoke execute on function public.part_object_is_shared(text) from public;
grant execute on function public.part_object_is_shared(text) to anon, authenticated;

create policy "parts: owner reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'parts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "parts: shared parts are readable" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'parts' and public.part_object_is_shared(name));
create policy "parts: owner uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'parts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_has_room()
  );
create policy "parts: owner updates" on storage.objects
  for update to authenticated
  using (bucket_id = 'parts' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'parts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "parts: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'parts' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- custom_parts rows must point into the owner's own folder of the parts bucket.
alter table public.custom_parts
  add constraint custom_parts_storage_path_check
  check (storage_path is null or storage_path like 'parts/%');

-- Upload limit: at most N part uploads (new or replaced package) per user per 24 hours.
create table public.part_upload_events (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index part_upload_events_owner_idx on public.part_upload_events (owner_id, created_at);
alter table public.part_upload_events enable row level security;
-- No policies: only the trigger below (security definer) writes or reads it.

create or replace function public.count_part_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := (public.cirku_limits() ->> 'part_uploads_per_day')::integer;
begin
  -- Visibility or name changes are not uploads; a new package (size, version, path) is.
  if tg_op = 'UPDATE' and new.size_bytes = old.size_bytes
     and new.version is not distinct from old.version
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

create trigger custom_parts_count_upload
  before insert or update on public.custom_parts
  for each row execute function public.count_part_upload();

-- An unlisted or public part by id ("anyone with the link"), without listing anything.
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
    'owner_name', coalesce(nullif(pr.display_name, ''), 'A Cirku user')
  )
  from public.custom_parts c
  left join public.profiles pr on pr.id = c.owner_id
  where c.id = p_id and c.visibility in ('public', 'unlisted');
$$;

grant execute on function public.get_shared_part(uuid) to anon, authenticated;
