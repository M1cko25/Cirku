-- Explicit table privileges for the Data API roles (ADR-108).
-- Supabase projects made since 2026-05-30 no longer give anon / authenticated access to new tables in
-- `public` by default. The earlier migrations relied on that default, so on the cloud project every
-- direct table request failed with 42501 "permission denied for table projects".
-- These grants only open the door; the RLS policies still decide which rows each user gets.
-- Safe to run on a database that already has the old defaults.

-- Signed-in users: only what the app and the policies use.
grant select on public.profiles to authenticated; -- update (display_name, avatar_url) is in cloud_base
grant select, insert, update, delete on public.projects to authenticated;
grant select, delete on public.project_versions to authenticated; -- written by save_project_version()
grant select, insert, update, delete on public.assets to authenticated;
grant select on public.share_links to authenticated; -- update (revoked_at) is in cloud_base
grant select, insert, update, delete on public.custom_parts to authenticated;
grant select on public.ai_usage to authenticated;

-- Signed-out visitors: public projects and public parts only (RLS filters the rows).
grant select on public.projects, public.project_versions, public.custom_parts to anon;

-- part_upload_events and storage_cleanup_queue stay closed: only security definer functions use them.
