---
tags: [plan, database]
updated: 2026-12-15
author: Ethan (Orca bot)
status: reviewed
---
# ERD — Supabase data model

Entity relationship diagram for Cirku's Supabase Postgres database. The base schema below matches the
seven tables of the first-cut data model in [[Architecture]] exactly (plus `auth.users`, which Supabase
owns). Anything not in that table is kept apart in **Suggested additions** at the end. Schema changes
follow [[supabase-migration]]; ERDs follow [[erd-dbml]]. Updated 2026-12-15 by Claude for [[Decisions]] ADR-008 (desktop-only, local compile): `compile_jobs`, `compile_artifacts`, `compile_status`, asset kind `build` and the `builds` bucket are removed; `custom_parts` (ADR-005, step 4.9) joins the base schema. If this file, `cirku.dbml` and [[Architecture]] disagree, update all three.

Types are proposed Postgres types for the first migration (Phase 4.1 in [[Implementation Phases]]).
Columns not named in [[Architecture]] (timestamps, extra ids) are **not** added here; see Suggested additions.

## Diagram (DBML)

Paste [cirku.dbml](cirku.dbml) into https://dbdiagram.io/d to view.
It holds the base schema (Section 1) and the Suggested additions as a separate `suggested_additions` TableGroup (Section 2).

```dbml
// Cirku: Supabase Postgres schema (ERD)
// Source of truth: vault/01 Plan/Architecture.md, "Supabase data model (first cut)".
// View: paste this whole file into https://dbdiagram.io/d
// Section 1 = base schema (auth.users + the seven tables). Updated 2026-12-15 for ADR-008 (desktop-only, local compile). Section 2 = suggested additions (proposals only).

Project cirku {
  database_type: 'PostgreSQL'
  Note: '''
  Cirku Supabase data model, first cut (Phase 4.1).
  Every public table has row level security enabled; see each table Note for its RLS rule.
  Storage buckets: models (private, {uid}/... prefix), thumbnails (public read), parts (opt-in custom part uploads).
  No compile tables or builds bucket: compiling is local (ADR-008).
  '''
}

// ============================================================
// SECTION 1: BASE SCHEMA (matches Architecture.md exactly)
// ============================================================

Enum plan_tier {
  free [note: 'Other tiers TBD, see Open Questions 2 (pricing)']
}

Enum project_visibility {
  private [note: 'Default']
  unlisted [note: 'Readable by link, not listed']
  public
}

Enum asset_kind {
  model
  thumbnail
}

Table auth.users [headercolor: #7F8C8D] {
  id uuid [pk, note: 'auth.uid(); Supabase-managed, never written by app code']
  Note: 'Supabase Auth table (not ours). Shown only for the 1:1 link to profiles.'
}

Table profiles {
  id uuid [pk, note: '= auth.users.id; row created by a sign-up trigger']
  display_name text
  plan plan_tier [note: 'Drives AI credits and limits; client must not update it']
  Note: 'RLS: owner read/write (id = auth.uid()). Block client updates to plan.'
}

Table projects {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null]
  title text [not null]
  current_version_id uuid [note: 'Nullable; circular FK added after project_versions exists, deferrable; must belong to this project']
  visibility project_visibility [not null, default: 'private']
  Note: 'RLS: owner all (owner_id = auth.uid()); public/unlisted read. Unlisted is readable by id or share link but not listed in public browse.'
}

Table project_versions {
  id uuid [pk, default: `gen_random_uuid()`]
  project_id uuid [not null]
  document jsonb [note: 'Full project file (project-format, has schemaVersion); binaries are Storage refs, never inline']
  created_by uuid [note: 'User or ai: nullable, null = ai (see suggested author_kind)']
  created_at timestamptz [default: `now()`]
  Note: 'RLS: via project (exists a projects row the caller may read); insert only by the project owner.'
}

Table assets {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null]
  kind asset_kind [not null]
  storage_path text [unique, note: 'Path in models / thumbnails bucket, prefixed {uid}/']
  meta jsonb [note: 'Model sidecar (mount points, materials, tri count), sizes']
  Note: 'RLS: owner (owner_id = auth.uid()); storage policies mirror it with the {uid}/ prefix.'
}

Table share_links {
  slug text [pk, note: 'Unguessable random slug made by the share Edge Function']
  project_id uuid [not null]
  version_id uuid [note: 'Nullable: null = current version; set = frozen snapshot']
  expires_at timestamptz [note: 'Nullable = never expires']
  Note: 'RLS: public read by slug. Plain RLS cannot limit reads to one slug without allowing listing, so read via the share Edge Function or a security definer get_share(slug). Insert/delete by project owner.'
}

Table custom_parts {
  id uuid [pk, default: `gen_random_uuid()`]
  owner_id uuid [not null]
  name text [not null]
  visibility project_visibility [not null, default: 'private']
  version text [note: 'Part version from part.json, e.g. 1.0.0']
  licence text
  source text [note: 'How it was made: ai, user, import']
  storage_path text [unique, note: '.cirkupart package in the parts bucket, prefixed {uid}/']
  created_at timestamptz [default: `now()`]
  Note: 'Phase 4.9 (ADR-005). Opt-in upload of a locally made custom part. RLS: owner all; public/unlisted read. No brand logos (ADR-004).'
}

Table ai_usage {
  user_id uuid [not null]
  tokens integer
  cost numeric(12,6) [note: 'numeric, not float, for money']
  created_at timestamptz [default: `now()`]

  indexes {
    (user_id, created_at) [name: 'ai_usage_user_created_idx', note: 'Plan-limit checks']
  }
  Note: 'RLS: owner read (user_id = auth.uid()); insert by service role only (no insert policy). No PK in the first cut.'
}

TableGroup base_schema [color: #3498DB] {
  profiles
  projects
  project_versions
  assets
  share_links
  custom_parts
  ai_usage
  Note: 'The seven tables from Architecture.md'
}

// Base relationships
Ref: auth.users.id - profiles.id [delete: cascade]                  // 1:1
Ref: projects.owner_id > profiles.id                                 // many projects : 1 owner
Ref: project_versions.project_id > projects.id [delete: cascade]     // many versions : 1 project
Ref: projects.current_version_id - project_versions.id               // 0..1 : 0..1 current version
Ref: project_versions.created_by > profiles.id [delete: set null]    // author, null = ai
Ref: assets.owner_id > profiles.id
Ref: share_links.project_id > projects.id [delete: cascade]
Ref: share_links.version_id > project_versions.id [delete: cascade]  // optional pin
Ref: custom_parts.owner_id > profiles.id
Ref: ai_usage.user_id > profiles.id

// ============================================================
// SECTION 2: SUGGESTED ADDITIONS (proposals, NOT in the base schema)
// ============================================================

Note suggested_column_changes [color: #F4D03F] {
  '''
  Suggested column changes to base tables (not drawn above):
  - created_at / updated_at on every table (lists, autosave conflict warning 4.3)
  - ai_usage: id uuid PK, project_id, model (dedup, Realtime, per-project cost)
  - project_versions: author_kind enum (user/ai) + message (6.6 undo history)
  - assets: project_id FK nullable (find, remix, clean up)
  - projects: thumbnail_asset_id, remixed_from_id, is_template (4.5 Remix, 7.1 templates)
  - share_links: created_by, created_at, revoked_at (owners can revoke)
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
| `project_visibility` | `private`, `unlisted`, `public` | From [[Architecture]]. Default `private`. |
| `asset_kind` | `model`, `thumbnail` | Matches the `models` and `thumbnails` buckets. |

## Entities

### auth.users (Supabase-managed)
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK | `auth.uid()`; never write to this schema from app code. |

### profiles
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK, FK → auth.users.id | 1:1 with the auth user; `on delete cascade`. Created by a trigger on sign-up. |
| display_name | text | | |
| plan | plan_tier | | Drives AI credits and limits. Client must not be able to update it (see RLS). |

### projects
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK | `default gen_random_uuid()` |
| owner_id | uuid | FK → profiles.id | not null |
| title | text | | not null |
| current_version_id | uuid | FK → project_versions.id | Nullable (a new project has no version yet). Circular FK: add it after both tables exist, `deferrable`. Must belong to the same project. |
| visibility | project_visibility | | not null, default `private` |

### project_versions
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK | |
| project_id | uuid | FK → projects.id | not null, `on delete cascade` |
| document | jsonb | | Full project file (`project-format`, has `schemaVersion`). Binaries are Storage refs, never inline. |
| created_by | uuid | FK → profiles.id | "user or `ai`" in [[Architecture]]: proposed as nullable uuid where null = AI. See Suggested additions for a clearer `author_kind`. |
| created_at | timestamptz | | `default now()` |

### assets
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK | |
| owner_id | uuid | FK → profiles.id | not null |
| kind | asset_kind | | not null |
| storage_path | text | | Path in the `models` / `thumbnails` bucket, prefixed `{uid}/`. Unique. |
| meta | jsonb | | Model sidecar (mount points, materials, tri count), sizes, etc. |

### share_links
| Column | Type | Key | Notes |
|---|---|---|---|
| slug | text | PK | Unguessable random slug, made by the `share` Edge Function. |
| project_id | uuid | FK → projects.id | not null, `on delete cascade` |
| version_id | uuid | FK → project_versions.id | Nullable: null = always the project's current version; set = frozen snapshot. |
| expires_at | timestamptz | | Nullable = never expires. |

### custom_parts
| Column | Type | Key | Notes |
|---|---|---|---|
| id | uuid | PK | |
| owner_id | uuid | FK → profiles.id | not null |
| name | text | | not null |
| visibility | project_visibility | | not null, default `private` |
| version | text | | From `part.json`. |
| licence | text | | |
| source | text | | `ai`, `user` or `import`. |
| storage_path | text | | `.cirkupart` package in the `parts` bucket, prefixed `{uid}/`. Unique. |
| created_at | timestamptz | | `default now()` |

### ai_usage
| Column | Type | Key | Notes |
|---|---|---|---|
| user_id | uuid | FK → profiles.id | not null. No PK in the first cut (see Suggested additions). |
| tokens | integer | | |
| cost | numeric(12,6) | | Use numeric, not float, for money. |
| created_at | timestamptz | | `default now()`; index `(user_id, created_at)` for plan-limit checks. |

## Relationships

| From | To | Cardinality | Via |
|---|---|---|---|
| auth.users | profiles | 1 : 1 | `profiles.id` = `auth.users.id` |
| profiles | projects | 1 : 0..n | `projects.owner_id` |
| projects | project_versions | 1 : 0..n | `project_versions.project_id` |
| projects | project_versions (current) | 0..1 : 0..1 | `projects.current_version_id` |
| profiles | project_versions | 0..1 : 0..n | `project_versions.created_by` (null = AI) |
| profiles | assets | 1 : 0..n | `assets.owner_id` |
| projects | share_links | 1 : 0..n | `share_links.project_id` |
| project_versions | share_links | 0..1 : 0..n | `share_links.version_id` (optional pin) |
| profiles | custom_parts | 1 : 0..n | `custom_parts.owner_id` |
| profiles | ai_usage | 1 : 0..n | `ai_usage.user_id` |

## RLS summary

Every table has `enable row level security` ([[supabase-migration]] step 2). Rules are from the
[[Architecture]] data model table; the "Policy sketch" column is how to express them.

| Table | Rule (Architecture) | Policy sketch |
|---|---|---|
| profiles | owner read/write | select/update where `id = auth.uid()`; insert by sign-up trigger. Block client updates to `plan` (column grant or trigger). |
| projects | owner; public/unlisted read | all where `owner_id = auth.uid()`; select also where `visibility = 'public'`. Unlisted: readable by id/share link, but not listed in public browse queries. |
| project_versions | via project | `exists (select 1 from projects p where p.id = project_id and <projects policy>)`; insert only if caller owns the project. |
| assets | owner | all where `owner_id = auth.uid()`; storage policies mirror it with the `{uid}/` prefix. `thumbnails` bucket is public read. |
| share_links | public read by slug | Plain RLS can't limit to "by slug" without allowing listing; read through the `share` Edge Function or a `security definer` function `get_share(slug)`. Insert/delete by project owner. |
| custom_parts | owner; public/unlisted read | all where `owner_id = auth.uid()`; select also where `visibility = 'public'`; unlisted by id. Storage policies on `parts` mirror it. |
| ai_usage | owner read; insert by service role | select where `user_id = auth.uid()`; no insert/update/delete policy (service role bypasses RLS). |

Storage buckets: `models` (private, `{uid}/...`), `thumbnails` (public read), `parts` (opt-in uploads).

## Suggested additions

Not part of the base schema. Each is a proposal for a later migration; check against [[Architecture]]
before adding.

| Addition | Phase | Why |
|---|---|---|
| `created_at` / `updated_at` on every table | 4 | Needed for project lists, autosave conflict warning (4.3) and auditing; most tables lack them. |
| `ai_usage.id` (uuid PK) + `project_id`, `model` | 4 / 6 | A table without a PK is awkward for Realtime and dedup; per-project/model usage helps plan limits and cost tracking (6.2). |
| `project_versions.author_kind` enum (`user`/`ai`) + `message` | 6 | "null = ai" loses who triggered the AI; keep `created_by` = the user and mark AI separately (6.6 undo history). |
| `assets.project_id` (FK, nullable) | 4 | Lets a project's models/thumbnails be found, copied on Remix and cleaned up on delete. |
| `projects.thumbnail_asset_id`, `remixed_from_id`, `is_template` | 4 / 7 | Project cards need thumbnails; share-viewer "Remix" (4.5) and the three templates (7.1) need lineage and a template flag. |
| `share_links.created_by`, `created_at`, `revoked_at` | 4 | Owners need to see and revoke links they handed out. |
| `project_collaborators` (project_id, user_id, role) | 8 | Realtime collaboration and team editing; RLS on projects would then check membership, not only owner. |
| `parts` + `part_versions` (community library) | 8 | Phase 3 parts live in the repo; a community part/model library needs owner, visibility and versioned JSON in the database. |
| `user_api_keys` (encrypted via Supabase Vault) | 6 | Bring-your-own-key for the AI proxy; must never be readable by the client. |
| `mcp_grants` (user, project, scope read/write) | 8 | Only if a remote MCP for cloud projects is added; the MVP MCP is local (ADR-008). |
| `classes`, `assignments`, `submissions` | 8 | Classroom features (assignments, auto-graded tests) for students and teachers. |
| `plans` (limits per tier) | 7 | Keeps AI credits and other limits in data instead of code once pricing is decided. |
