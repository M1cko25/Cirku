---
name: connect-supabase
description: Use when connecting a machine or CI to the Cirku Supabase project (cloud or local), or rotating its keys.
---
# connect-supabase

Keys never go in chat, commits or the vault. The person pastes them into git-ignored files themselves.

1. **Find the values** in the Supabase dashboard of the project:
   - Project URL: Project Settings > Data API (`https://<project-ref>.supabase.co`).
   - Publishable key (`sb_publishable_...`): Project Settings > API Keys. If there is none yet, create it there.
     The legacy `anon` key also works (`VITE_SUPABASE_ANON_KEY`) but Supabase is retiring it.
   - Project ref: the part of the dashboard URL after `/project/`.
2. **App env:** copy `.env.example` (repo root) to `.env` or `.env.local` in the repo root (Vite `envDir` points there) and fill `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`. `packages/supabase-client` `readSupabaseEnv()` refuses `sb_secret_` keys.
   Never put the secret key or `service_role` key in any `VITE_` variable: Vite ships those to the client.
3. **CLI link** (the CLI is a root devDependency, so use `npx supabase`):
   - `npx supabase login` (opens the browser; the person signs in).
   - `npx supabase link --project-ref <project-ref>` (asks for the database password; the person types it).
   - After linking: `npx supabase db push` applies `supabase/migrations` to the cloud project
     (see [[supabase-migration]]); `npx supabase gen types typescript --linked` regenerates DB types.
4. **Local stack** (optional): needs Docker Desktop; `npx supabase start` prints a local URL and keys.
   Point `.env.local` at those for offline work.
5. **CI:** add keys as GitHub Actions secrets only when a job needs them; never echo them in logs.
