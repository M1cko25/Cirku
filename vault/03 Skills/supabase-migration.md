---
name: supabase-migration
description: Use when changing Cirku's Supabase database schema, RLS policies, functions, or storage buckets.
---
# supabase-migration

1. `supabase migration new <short_name>` → edit the new SQL file in `supabase/migrations/`.
2. Every new table: `alter table ... enable row level security;` plus explicit policies (select/insert/update/delete) using `auth.uid()`. No table without RLS. Also `grant` each role exactly what it needs: new tables get no access by default (ADR-108), and RLS alone gives `42501 permission denied`.
3. Storage: buckets and policies also in migrations; private buckets use `{uid}/...` path prefixes.
4. `supabase db reset` locally; run RLS tests (`supabase test db` with pgTAP or the Vitest RLS suite).
5. Regenerate types: `supabase gen types typescript --local > packages/supabase-client/src/database.types.ts`.
6. Update the data model table in `vault/01 Plan/Architecture.md` if tables/columns changed.
7. Never put the service-role key in client code or commit it; Edge Functions read it from secrets.
8. Production: apply with `supabase db push` only after review; note it in the Handoff Log.
