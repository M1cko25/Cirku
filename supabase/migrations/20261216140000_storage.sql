-- Cirku Phase 4.4: Storage buckets for project binaries and thumbnails.
-- models: private; imported room models (.glb) and embedded custom part packages (.cirkupart)
--         referenced from project documents as "cirku-asset:models/<uid>/<sha256>.<ext>".
-- thumbnails: public read; "<uid>/<project id>.png".
-- Every object lives under the owner's "<uid>/" prefix.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('models', 'models', false, 50 * 1024 * 1024, null),
  ('thumbnails', 'thumbnails', true, 1024 * 1024, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- models: only the owner reads and writes its own folder. Shared projects get short-lived
-- signed URLs from the share Edge Function instead (step 4.5).
create policy "models: owner reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "models: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "models: owner updates" on storage.objects
  for update to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "models: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- thumbnails: public bucket (anyone can fetch by URL); only the owner writes.
create policy "thumbnails: owner lists" on storage.objects
  for select to authenticated
  using (bucket_id = 'thumbnails' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "thumbnails: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'thumbnails' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "thumbnails: owner updates" on storage.objects
  for update to authenticated
  using (bucket_id = 'thumbnails' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'thumbnails' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "thumbnails: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'thumbnails' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Storage used = project versions + every object in the caller's folders (exact, from Storage).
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
    ), 0);
$$;

revoke execute on function public.storage_used() from anon, public;
grant execute on function public.storage_used() to authenticated;
