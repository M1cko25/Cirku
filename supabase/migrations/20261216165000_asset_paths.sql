-- Fix (found by the 4.8/4.9 RLS tests): assets.storage_path and custom_parts.storage_path are
-- "<bucket>/<owner uid>/<file>", so the owner check is on the second path segment.

drop policy "assets: owner inserts" on public.assets;
create policy "assets: owner inserts" on public.assets
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) in ('models', 'thumbnails')
    and split_part(storage_path, '/', 2) = (select auth.uid())::text
  );

drop policy "assets: owner updates" on public.assets;
create policy "assets: owner updates" on public.assets
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and split_part(storage_path, '/', 1) in ('models', 'thumbnails')
    and split_part(storage_path, '/', 2) = (select auth.uid())::text
  );

drop policy "custom_parts: owner inserts" on public.custom_parts;
create policy "custom_parts: owner inserts" on public.custom_parts
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and (
      storage_path is null
      or (split_part(storage_path, '/', 1) = 'parts'
          and split_part(storage_path, '/', 2) = (select auth.uid())::text)
    )
  );

drop policy "custom_parts: owner updates" on public.custom_parts;
create policy "custom_parts: owner updates" on public.custom_parts
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and (
      storage_path is null
      or (split_part(storage_path, '/', 1) = 'parts'
          and split_part(storage_path, '/', 2) = (select auth.uid())::text)
    )
  );
