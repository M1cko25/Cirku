-- Cirku Phase 4.7 follow-up: versions are written only by save_project_version().
-- That security definer function checks the document size and the storage limit, computes size_bytes
-- itself and keeps the last 30 versions. A direct insert from the client skipped all of that (it could
-- claim size_bytes = 0 and store any size). The app only reads project_versions. See ADR-038.

drop policy if exists "project_versions: owner inserts" on public.project_versions;
revoke insert, update on public.project_versions from authenticated, anon;

-- The function ran as the caller and relied on that insert policy. It now runs as its owner; every
-- query in it is scoped to auth.uid() (projects by owner_id = auth.uid(), versions to that project)
-- and search_path is empty, so it cannot touch other users' rows.
alter function public.save_project_version(uuid, text, jsonb, text, uuid, boolean, text) security definer;
