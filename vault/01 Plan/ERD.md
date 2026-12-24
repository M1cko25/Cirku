---
tags: [plan, database]
updated: 2026-12-16
author: Ethan (Orca bot)
status: reviewed
---
# ERD — Supabase data model

Entity relationship diagram for Cirku's Supabase Postgres database. **Section 1 is the schema as built in
Phase 4** (`supabase/migrations/`, checked against the local database on 2026-12-16; ADR-033), plus
`auth.users`, which Supabase owns. Proposals not built yet are kept apart in **Suggested additions** at the end. Schema changes
follow [[supabase-migration]]; ERDs follow [[erd-dbml]]. Updated 2026-12-15 by Claude for [[Decisions]] ADR-008 (desktop-only, local compile): `compile_jobs`, `compile_artifacts`, `compile_status`, asset kind `build` and the `builds` bucket are removed; `custom_parts` (ADR-005, step 4.9) joins the base schema. If this file, `cirku.dbml` and [[Architecture]] disagree, update all three.

Types are the real Postgres types from the migrations (Phase 4.1–4.9 in [[Implementation Phases]]).
Columns and tables added beyond the first cut (timestamps, `local_id`, `part_upload_events`, …) are explained in ADR-033.

## Diagram (DBML)

Paste [cirku.dbml](cirku.dbml) into https://dbdiagram.io/d to view.
It holds the base schema (Section 1) and the Suggested additions as a separate `suggested_additions` TableGroup (Section 2).

```dbml
// Cirku: Supabase Postgres schema (ERD)
// Source of truth: supabase/migrations/ (Phase 4, branch phase-4/cloud). Section 1 is the schema AS BUILT
// (checked against the local database 2026-12-16, ADR-033). Section 2 = suggested additions (proposals only).
// View: paste this whole file into https://dbdiagram.io/d

Project cirku {
  database_type: 'PostgreSQL'
  Note: '''
  Cirku Supabase data model as built in Phase 4 (migrations 20261216120000 to 20261216170000).
  Every public table has row level security enabled; see each table Note for its rule.
  Storage buckets (owner folder = first path segment {uid}/ inside the bucket):
  models (private, 50 MB), thumbnails (public read, 1 MB, images), parts (private + shared read, 20 MB).
  Limits live in public.cirku_limits() (ADR-038). No compile tables or builds bucket (ADR-008).
  '''
}

// ============================================================
// SECTION 1: SCHEMA AS BUILT (Phase 4)
// ============================================================

Enum plan_tier {
  free [note: 'Other tiers TBD, see Open Questions 2 (pricing)']
}

Enum project_visibility {
  private [note: 'Default']
  unlisted [note: 'Readable by id or link, not listed']
  public
}

Enum asset_kind {
  model
  thumbnail
  part
}

Table auth.users [headercolor: #7F8C8D] {
  id uuid [pk, note: 'auth.uid(); Supabase-managed, never written by app code']
  Note: 'Supabase Auth table (not ours). Shown only for the 1:1 link to profiles.'
}

Table profiles {
  id uuid [pk, note: '= auth.users.id; row created by the handle_new_user trigger']
  display_name text [note: '<= 100 chars; default from email/provider name']
  avatar_url text [note: '<= 1000 chars']
  plan plan_tier [not null, default: 'free', note: 'Client cannot update it (column grants)']
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
  Note: 'RLS: owner read; owner update of display_name and avatar_url only. Deleted with the auth user (delete-account Edge Function).'
}

Table projects {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null, default: `auth.uid()`]
  local_id uuid [not null, note: 'id inside the local .cirku file; unique per owner']
  title text [not null, note: '1..200 chars']
  current_version_id uuid [note: 'Deferrable FK; trigger checks it belongs to this project']
  visibility project_visibility [not null, default: 'private']
  thumbnail_path text [note: '{uid}/{project id}.png inside the thumbnails bucket (no bucket prefix)']
  remixed_from_id uuid [note: 'Set when the first sync came from a Remix of a share link']
  size_bytes bigint [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]

  indexes {
    (owner_id, local_id) [unique]
    (owner_id, updated_at) [name: 'projects_owner_updated_idx']
  }
  Note: 'RLS: owner all; public read for everyone. Unlisted is read only through share functions. Rows are created and versioned by save_project_version() (ADR-034).'
}

Table project_versions {
  id uuid [pk, default: `gen_random_uuid()`]
  project_id uuid [not null]
  document jsonb [not null, note: 'Cloud document: binaries replaced by cirku-asset: refs (ADR-035)']
  created_by uuid [default: `auth.uid()`, note: 'null = ai or deleted user']
  device_name text [note: 'Shown in conflict prompt and history; <= 100 chars']
  size_bytes integer [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]

  indexes {
    (project_id, created_at) [name: 'project_versions_project_created_idx']
  }
  Note: 'RLS: read via project; written only by save_project_version() (keeps the last 30).'
}

Table assets {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null, default: `auth.uid()`]
  project_id uuid [note: 'Nullable; set null when the project is deleted']
  kind asset_kind [not null]
  storage_path text [unique, not null, note: '{bucket}/{uid}/...; models are content-addressed {sha256}.{ext}']
  meta jsonb [not null, default: '{}']
  size_bytes bigint [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]
  Note: 'RLS: owner all; insert/update only for paths in the caller folder. Storage policies mirror it.'
}

Table share_links {
  slug text [pk, note: '12 random chars; check ^[A-Za-z0-9]{10,32}$']
  project_id uuid [not null, note: 'One link per project; switching off sets revoked_at']
  version_id uuid [note: 'Null = current version (only mode used so far)']
  expires_at timestamptz
  created_by uuid [not null, default: `auth.uid()`]
  created_at timestamptz [not null, default: `now()`]
  revoked_at timestamptz

  indexes {
    project_id [name: 'share_links_project_idx']
    (created_by, created_at) [name: 'share_links_creator_created_idx', note: '20 links / 24 h']
  }
  Note: 'RLS: owner read and update(revoked_at) only. Created by create_share_link(); read by anyone via get_share_info / get_share_document (security definer) through the share Edge Function (ADR-037).'
}

Table custom_parts {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null, default: `auth.uid()`]
  part_id text [not null, note: 'Local part id, e.g. custom_motion_ab12; unique per owner']
  name text [not null]
  visibility project_visibility [not null, default: 'private']
  version text
  licence text
  source text [note: 'ai, user or import']
  verified boolean [not null, default: false, note: 'Owner ticked "I checked this part"']
  storage_path text [unique, note: 'parts/{uid}/{part_id}/{sha256}.cirkupart (uploads before ADR-040: parts/{uid}/{part_id}.cirkupart)']
  content_sha256 text [note: 'SHA-256 of the uploaded package; compared with the local one for "Changed" (ADR-040)']
  size_bytes bigint [not null, default: 0]
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]

  indexes {
    (owner_id, part_id) [unique]
  }
  Note: 'Step 4.9. RLS: owner all; public rows listed for everyone; unlisted only via get_shared_part(id) and the file path. Only me = no row.'
}

Table part_upload_events {
  owner_id uuid [not null]
  created_at timestamptz [not null, default: `now()`]
  Note: 'Counts part uploads for the 30 / day limit (count_part_upload trigger). RLS on, no policies.'
}

Table storage_cleanup_queue {
  id bigint [pk, increment]
  bucket_id text [not null, note: 'models, thumbnails or parts']
  name text [not null, note: '{uid}/... path inside the bucket']
  owner_id uuid [not null, note: 'Folder owner; no FK so rows survive account deletion']
  reason text [not null]
  state text [not null, default: 'pending', note: 'pending or claimed']
  attempts integer [not null, default: 0]
  last_error text
  enqueued_at timestamptz [not null, default: `now()`]
  claimed_at timestamptz

  indexes {
    (bucket_id, name) [unique]
    (owner_id, state)
  }
  Note: 'Files that may be unused (ADR-039). Filled by delete triggers and the orphan sweep; emptied by the storage-cleanup Edge Function. RLS on, no client access.'
}

Table ai_usage {
  user_id uuid [not null]
  tokens integer
  cost numeric [note: 'numeric, not float, for money']
  created_at timestamptz [not null, default: `now()`]

  indexes {
    (user_id, created_at) [name: 'ai_usage_user_created_idx', note: 'Plan-limit checks']
  }
  Note: 'Phase 6. RLS: owner read; no client writes. No PK yet.'
}

TableGroup base_schema [color: #3498DB] {
  profiles
  projects
  project_versions
  assets
  share_links
  custom_parts
  part_upload_events
  ai_usage
  Note: 'Built in Phase 4'
}

// Relationships (all to profiles cascade on delete unless noted)
Ref: auth.users.id - profiles.id [delete: cascade]                    // 1:1
Ref: projects.owner_id > profiles.id [delete: cascade]
Ref: projects.remixed_from_id > projects.id [delete: set null]
Ref: project_versions.project_id > projects.id [delete: cascade]
Ref: projects.current_version_id - project_versions.id [delete: set null] // deferrable
Ref: project_versions.created_by > profiles.id [delete: set null]
Ref: assets.owner_id > profiles.id [delete: cascade]
Ref: assets.project_id > projects.id [delete: set null]
Ref: share_links.project_id > projects.id [delete: cascade]
Ref: share_links.version_id > project_versions.id [delete: cascade]
Ref: share_links.created_by > profiles.id [delete: cascade]
Ref: custom_parts.owner_id > profiles.id [delete: cascade]
Ref: part_upload_events.owner_id > profiles.id [delete: cascade]
Ref: ai_usage.user_id > profiles.id [delete: cascade]

// ============================================================
// SECTION 2: SUGGESTED ADDITIONS (proposals, NOT in the base schema)
// ============================================================

Note suggested_column_changes [color: #F4D03F] {
  '''
  Suggested column changes to built tables (not drawn above). Adopted in Phase 4 and removed from this list:
  timestamps, assets.project_id, projects.remixed_from_id, share_links created_by/created_at/revoked_at.
  - ai_usage: id uuid PK, project_id, model (dedup, Realtime, per-project cost)
  - project_versions: author_kind enum (user/ai) + message (6.6 undo history)
  - projects: is_template (7.1 templates)
  '''
}

Enum collaborator_role {
  viewer
  editor
}

Table project_collaborators [headercolor: #E67E22] {
  project_id uuid [not null]
  user_id uuid [not null]
  role collaborator_role [not null, default: 'viewer']
  created_at timestamptz [default: `now()`]

  indexes {
    (project_id, user_id) [pk]
  }
  Note: 'Phase 8. Realtime collaboration / team editing; projects RLS would then check membership. RLS: owner manages; members read their rows.'
}

Table parts [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null]
  slug text [unique, not null]
  visibility project_visibility [not null, default: 'private']
  current_version_id uuid
  Note: 'Phase 8. Community part / model library (Phase 3 parts live in the repo); may grow out of custom_parts. RLS: owner all; public read.'
}

Table part_versions [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  part_id uuid [not null]
  definition jsonb [note: 'Part SDK JSON (pins, model ref, symbol, fidelity label)']
  created_at timestamptz [default: `now()`]
  Note: 'Phase 8. Versioned part definitions. RLS: via part.'
}

Table user_api_keys [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  provider text [not null]
  vault_secret_id uuid [note: 'Key stored in Supabase Vault, never readable by the client']
  created_at timestamptz [default: `now()`]
  Note: 'Phase 6. Bring-your-own-key for ai-proxy. RLS: owner insert/delete only; secret read by service role.'
}

Table mcp_grants [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  user_id uuid [not null]
  project_id uuid [not null]
  scope text [not null, note: 'read or read_write']
  created_at timestamptz [default: `now()`]
  Note: 'Phase 8, only if a remote MCP for cloud projects is added (MVP MCP is local, ADR-008). RLS: owner.'
}

Table classes [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  teacher_id uuid [not null]
  name text [not null]
  Note: 'Phase 8 classroom features. RLS: teacher all; enrolled students read.'
}

Table assignments [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  class_id uuid [not null]
  template_project_id uuid
  title text [not null]
  due_at timestamptz
  Note: 'Phase 8. Assignment with a starter project and auto-graded tests.'
}

Table submissions [headercolor: #E67E22] {
  id uuid [pk, default: `gen_random_uuid()`]
  assignment_id uuid [not null]
  student_id uuid [not null]
  project_version_id uuid [not null]
  score numeric(5,2)
  submitted_at timestamptz [default: `now()`]
  Note: 'Phase 8. RLS: student own rows; class teacher reads all.'
}

Table plans [headercolor: #E67E22] {
  tier plan_tier [pk]
  ai_credits integer
  Note: 'Phase 7. Limits per tier as data, once pricing is decided. RLS: public read; write by service role.'
}

TableGroup suggested_additions [color: #E67E22] {
  project_collaborators
  parts
  part_versions
  user_api_keys
  mcp_grants
  classes
  assignments
  submissions
  plans
  Note: 'Proposals only; not in Architecture.md yet'
}

// Suggested relationships
Ref: project_collaborators.project_id > projects.id [delete: cascade]
Ref: project_collaborators.user_id > profiles.id [delete: cascade]
Ref: parts.owner_id > profiles.id
Ref: part_versions.part_id > parts.id [delete: cascade]
Ref: parts.current_version_id - part_versions.id
Ref: user_api_keys.user_id > profiles.id [delete: cascade]
Ref: mcp_grants.user_id > profiles.id [delete: cascade]
Ref: mcp_grants.project_id > projects.id [delete: cascade]
Ref: classes.teacher_id > profiles.id
Ref: assignments.class_id > classes.id [delete: cascade]
Ref: assignments.template_project_id > projects.id
Ref: submissions.assignment_id > assignments.id [delete: cascade]
Ref: submissions.student_id > profiles.id
Ref: submissions.project_version_id > project_versions.id
Ref: profiles.plan > plans.tier
```

## Enums

| Enum | Values | Note |
|---|---|---|
| `plan_tier` | `free` (others TBD) | Plan names depend on [[Open Questions]] 2 (pricing). |
| `project_visibility` | `private`, `unlisted`, `public` | Used by `projects` and `custom_parts`. Default `private`. |
| `asset_kind` | `model`, `thumbnail`, `part` | One per bucket. |

## Entities (as built)

Every table has `created_at` (and `updated_at` where rows change), `default now()`. Owner columns default
to `auth.uid()`. Full column list with checks: the DBML above.

| Table | Columns beyond id / owner / timestamps | Notes |
|---|---|---|
| `profiles` | display_name, avatar_url, plan | Created by the `handle_new_user` trigger. Clients may update only display_name and avatar_url. |
| `projects` | local_id, title, current_version_id, visibility, thumbnail_path, remixed_from_id, size_bytes | `(owner_id, local_id)` unique: one cloud project per local file id. `current_version_id` is a deferrable FK checked by trigger to belong to the project. |
| `project_versions` | project_id, document jsonb, created_by, device_name, size_bytes | Written only by `save_project_version()`, which keeps the last 30. Binaries in `document` are `cirku-asset:` refs (ADR-035). |
| `assets` | project_id, kind, storage_path, meta, size_bytes | `storage_path` = `<bucket>/<uid>/…`, unique. Models are content-addressed (`<sha256>.<ext>`). |
| `share_links` | slug (PK), project_id, version_id, expires_at, created_by, revoked_at | One link per project; off = `revoked_at` set, on again keeps the slug. Created by `create_share_link()` (20 / 24 h). |
| `custom_parts` | part_id, name, visibility, version, licence, source, verified, storage_path, content_sha256, size_bytes | `(owner_id, part_id)` unique; `storage_path` like `parts/%`, one file per uploaded version named after its hash (ADR-040). "Only me" = no row. |
| `part_upload_events` | owner_id, created_at | Filled by the `count_part_upload` trigger for the 30 uploads / day limit. |
| `ai_usage` | user_id, tokens, cost, created_at | Phase 6. No PK yet. |
| `storage_cleanup_queue` | bucket_id, name, owner_id, reason, state, attempts, last_error, enqueued_at, claimed_at | Files that may be unused (ADR-039). `(bucket_id, name)` unique. Filled by delete triggers on projects, project_versions, assets, custom_parts and by the orphan sweep; emptied by the `storage-cleanup` Edge Function. |

## Functions (security definer unless noted)

| Function | Who calls it | What it does |
|---|---|---|
| `save_project_version(local_id, title, document, device_name, base_version_id, force, remixed_from_slug)` | signed-in app | Creates the project on first sync, adds a version, returns `ok` or `conflict` (ADR-034); checks document size and storage limits. Refs must be the caller's own existing model files (`asset_missing:<name>` otherwise, ADR-039). |
| `create_share_link(project_id)` | `share` function as the user | Returns the project's slug (re-enables a revoked one); 20 / 24 h. |
| `get_share_info(slug)`, `get_share_document(slug)` | anyone (share page, `share` function) | Title, owner name, thumbnail; current document of a live link. |
| `share_link_project(slug)` | policies | Project id of a live link. |
| `get_shared_part(id)` | anyone | An unlisted or public custom part's row (current version: `storage_path`, `content_sha256`). |
| `storage_used()`, `storage_has_room()` | app, upload policies | Bytes used (versions + files in the user's folders, minus files queued for removal) and the 500 MB check. |
| `storage_cleanup_enqueue_orphans(owner, grace)`, `storage_cleanup_claim(owner, limit)`, `storage_cleanup_finish(done, failed)` | `storage-cleanup` function (service role only) | Queue unreferenced files older than the grace (1 day); claim rows still unreferenced under the owner lock; record results (ADR-039). |
| `share_owner(slug)` | `share` function (service role only) | Owner of a live share link, so only that owner's files are signed. |
| `storage_object_is_referenced(bucket, name)`, `storage_owner_lock(uid)` | internal | Owner-scoped "is this file still used?" check and the per-owner advisory lock. |
| `cirku_limits()` (plain) | functions, app via RPC | All limits as jsonb (ADR-038). |

## Relationships

| From | To | Cardinality | Via |
|---|---|---|---|
| auth.users | profiles | 1 : 1 | `profiles.id` (cascade) |
| profiles | projects, assets, custom_parts, share_links, part_upload_events, ai_usage | 1 : 0..n | owner / user / created_by columns (cascade) |
| projects | project_versions | 1 : 0..n | `project_versions.project_id` (cascade) |
| projects | project_versions (current) | 0..1 : 0..1 | `projects.current_version_id` (set null, deferrable) |
| projects | projects (remix) | 0..1 : 0..n | `projects.remixed_from_id` (set null) |
| projects | assets | 0..1 : 0..n | `assets.project_id` (set null) |
| projects | share_links | 1 : 0..n (one used) | `share_links.project_id` (cascade) |
| project_versions | share_links | 0..1 : 0..n | `share_links.version_id` (optional pin, unused so far) |
| profiles | project_versions | 0..1 : 0..n | `project_versions.created_by` (set null) |

## RLS summary (as built)

Every public table has RLS enabled. Tests: `supabase/tests/rls.test.mjs`, `custom-parts.test.mjs`, `storage-cleanup.test.mjs`, `part-reupload.test.mjs` (`npm run test:rls`, local stack; 36 tests).

| Table | Policies |
|---|---|
| profiles | select own row; update own `display_name`, `avatar_url` (column grants). No insert/delete from clients. |
| projects | owner select/insert/update/delete; select also `visibility = 'public'`. Unlisted is only reachable through share functions. The app creates projects through `save_project_version()`. |
| project_versions | select when the project is readable; owner delete. No client insert/update (migration `20261216180000`): versions are written only by `save_project_version()`, which enforces the limits. |
| assets | owner select/insert/update/delete; insert/update only when `storage_path` is in the caller's folder. |
| share_links | owner select; owner update of `revoked_at` only; no client insert/delete. |
| custom_parts | owner all (path must be `parts/<uid>/…`); select also `visibility = 'public'`. |
| part_upload_events, ai_usage | ai_usage: owner select. part_upload_events: no policies. Neither is writable by clients. |
| storage_cleanup_queue | No policies; all privileges revoked from anon and authenticated. |
| storage.objects | `models`: owner folder only, shared models through signed URLs. `thumbnails`: public read, owner write. `parts`: owner folder, read also when `part_object_is_shared(name)`. Uploads also need `storage_has_room()`. |

## Suggested additions

Not part of the base schema. Each is a proposal for a later migration; check against [[Architecture]]
before adding.

| Addition | Phase | Why |
|---|---|---|
| `created_at` / `updated_at` on every table | 4 | Needed for project lists, autosave conflict warning (4.3) and auditing; most tables lack them. | **Built in Phase 4.**
| `ai_usage.id` (uuid PK) + `project_id`, `model` | 4 / 6 | A table without a PK is awkward for Realtime and dedup; per-project/model usage helps plan limits and cost tracking (6.2). |
| `project_versions.author_kind` enum (`user`/`ai`) + `message` | 6 | "null = ai" loses who triggered the AI; keep `created_by` = the user and mark AI separately (6.6 undo history). |
| `assets.project_id` (FK, nullable) | 4 | Lets a project's models/thumbnails be found, copied on Remix and cleaned up on delete. | **Built in Phase 4.**
| `projects.thumbnail_asset_id`, `remixed_from_id`, `is_template` | 4 / 7 | Project cards need thumbnails; share-viewer "Remix" (4.5) and the three templates (7.1) need lineage and a template flag. **`remixed_from_id` and `thumbnail_path` built in Phase 4; `is_template` still open.** |
| `share_links.created_by`, `created_at`, `revoked_at` | 4 | Owners need to see and revoke links they handed out. | **Built in Phase 4.**
| `project_collaborators` (project_id, user_id, role) | 8 | Realtime collaboration and team editing; RLS on projects would then check membership, not only owner. |
| `parts` + `part_versions` (community library) | 8 | Phase 3 parts live in the repo; a community part/model library needs owner, visibility and versioned JSON in the database. |
| `user_api_keys` (encrypted via Supabase Vault) | 6 | Bring-your-own-key for the AI proxy; must never be readable by the client. |
| `mcp_grants` (user, project, scope read/write) | 8 | Only if a remote MCP for cloud projects is added; the MVP MCP is local (ADR-008). |
| `classes`, `assignments`, `submissions` | 8 | Classroom features (assignments, auto-graded tests) for students and teachers. |
| `plans` (limits per tier) | 7 | Keeps AI credits and other limits in data instead of code once pricing is decided. |
| `market_*` tables (profiles, listings, versions, library, downloads, reviews, reports, reviewers) | 11 | Marketplace with free sharing (ADR-109, ADR-110). Clients read through RLS and write only through the `market_*` functions. **Built in Phase 11.** |
