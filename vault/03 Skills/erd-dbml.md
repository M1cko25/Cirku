---
name: erd-dbml
description: Use when making or updating an ERD (entity relationship diagram) for Cirku's database. Every ERD is written in dbdiagram.io DBML syntax.
---
# erd-dbml

1. **Source of truth.** Read the "Supabase data model" table in [[Architecture]] and any SQL in
   `supabase/migrations/` (migrations win if they exist). The base schema has exactly those tables plus
   `auth.users`; never slip your own ideas into it.
2. **Syntax.** DBML as documented at https://dbml.dbdiagram.io/docs (check it if unsure). No Mermaid.
3. **Naming.** snake_case tables and columns as in the database. Supabase tables as `Table auth.users`;
   app tables in `public` (no prefix). Postgres types: `uuid`, `text`, `jsonb`, `timestamptz`,
   `integer`, `numeric(12,6)` for money.
4. **Enums.** One `Enum name { ... }` per Postgres enum, used as the column type. Put a value note
   (`value [note: '...']`) on values that are proposed or TBD.
5. **Columns.** Settings in brackets: `pk`, `not null`, `unique`, `default: \`now()\``,
   `note: '...'`. Escape apostrophes as `\'` (or avoid them). Composite keys go in `indexes { (a, b) [pk] }`.
6. **Refs and cardinality.** Separate `Ref:` lines after the tables, FK side first:
   - `>` many-to-one (`projects.owner_id > profiles.id`)
   - `-` one-to-one (`auth.users.id - profiles.id`)
   - `<` one-to-many, `<>` many-to-many (avoid; use a join table)
   Add `[delete: cascade]` / `[delete: set null]` where the migration should.
   A value that only lives inside the project JSON (e.g. `device_id`) is a column note, not a Ref.
7. **RLS.** Every table gets a `Note: 'RLS: ...'` with the rule from [[Architecture]] and how
   to express it (`owner_id = auth.uid()`, service role only, etc.). See [[supabase-migration]].
8. **Two sections.** Section 1 = base schema in `TableGroup base_schema`. Section 2 = proposals
   in `TableGroup suggested_additions [color: #E67E22]` with `headercolor: #E67E22` tables, each
   Note saying the phase and one line why. Column changes to base tables go in a sticky
   `Note suggested_column_changes { ... }`, not into the base tables.
9. **Files.**
   - `vault/01 Plan/cirku.dbml`: the full schema, pastes into dbdiagram.io as is.
   - `vault/01 Plan/ERD.md`: frontmatter (`tags: [plan, database]`, `updated:`), the line
     "Paste cirku.dbml into https://dbdiagram.io/d to view", a ```dbml block identical to the
     file, then enums, a table per entity (column, type, key, notes), relationships, RLS
     summary, Suggested additions.
10. **Check it renders.** Paste `cirku.dbml` into https://dbdiagram.io/d: no red errors, every
    table and ref drawn. Offline: `npm i @dbml/core` in a temp folder and run
    `new (require('@dbml/core').Parser)().parse(src, 'dbmlv2')`; it must not throw.
11. **Keep in sync.** When the ERD changes the base schema, update the data model table in
    [[Architecture]] and follow [[supabase-migration]] for the SQL. Bump `updated:` in ERD.md.
