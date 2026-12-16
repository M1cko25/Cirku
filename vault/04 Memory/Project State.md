---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 4 — Supabase backend.** Steps 4.0b and 4.1–4.9 are done; 4.0a is partial (sim speed). 4.0a/4.0b are
merged into `main` (PR #19). Steps 4.1–4.9 (accounts and cloud) are merged into `main` (PR #20, sign-out confirmation PR #21);
storage cleanup is on `phase-4/storage-cleanup` and part re-upload on `phase-4/part-reupload` (built on top of storage cleanup),
both waiting for Mico's review and PR. See [[Implementation Phases#Phase 4 — Supabase backend]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Claude (Opus 5.5), Orca worker: **updating an uploaded part** on `phase-4/part-reupload`, ADR-040.
- An edited cloud part shows an orange **Changed** badge; its visibility menu has **Upload new version** on top (approved design, [[Accounts and Cloud v1]] section D). Changed = the local package's SHA-256 differs from the uploaded one.
- Each version is its own file `parts/<uid>/<part_id>/<sha256>.cirkupart`; the old one is removed by storage cleanup once no row refers to it. Projects and share links keep their embedded copy.
- 36 RLS/integration tests pass on the local stack (5 new); checked in the app (frontend in headless Edge against the local stack), screenshot `06 Design/assets/phase-4-part-reupload.png`. Nothing deployed.
- **To deploy (Mico), after storage cleanup's list below:** `npx supabase db push` (adds migration `20261216200000_part_reupload.sql`), then a new app build. No Edge Function changes.

Earlier, 2026-12-16 — Claude (Opus 5.5), Orca worker: **storage cleanup** (no UI) on `phase-4/storage-cleanup`, ADR-039.
- Deleted projects', versions', models' and parts' files are queued by triggers and removed by the new `storage-cleanup` Edge Function (Storage API), only when nothing of the owner still refers to them; queued files stop counting in Settings → Account at once.
- `share` now signs only the owner's files. 31 RLS/integration tests pass on the local stack; nothing deployed.
- **To deploy (Mico):** `npx supabase db push` (migration `20261216190000_storage_cleanup.sql`), `npx supabase functions deploy storage-cleanup --no-verify-jwt`, `npx supabase functions deploy share --no-verify-jwt`, then a new app build. Optional: a schedule POSTing to `/functions/v1/storage-cleanup` with the secret key.

Earlier, 2026-12-16 — Claude (Opus 5.5), Orca worker: **4.1–4.9 accounts and cloud** on `phase-4/cloud` per [[Accounts and Cloud v1]] (paused once for Mico, then finished; merged as PR #20; sign-out confirmation PR #21).
- 8 migrations (`supabase/migrations/`), Edge Functions `share` and `delete-account`, RLS tests (`npm run test:rls`, 23 tests, local stack only).
- App: sign in (magic link; GitHub/Google ready but need OAuth apps), session in the OS keychain, `cirku://` deep links, keep-in-cloud prompt, sync on save, conflict prompt, version history, Open from cloud, share links (read-only + Remix), share page `apps/share-page/`, custom part visibility/upload, limits as messages.
- All flows checked in the real app against the local stack (screenshots `06 Design/assets/phase-4-*.png`). Found and fixed on the way: Open from cloud listed other users' public projects; Enter on a part's visibility button also placed the part; clients could write project versions directly and skip the size/storage limits.
- Decisions ADR-033 to ADR-038; [[ERD]], `cirku.dbml`, [[Architecture]] now show the schema as built.
- Nothing was pushed or deployed to the linked cloud Supabase project.

## Next step
1. Mico: review `phase-4/storage-cleanup`, then `phase-4/part-reupload` (it contains storage cleanup), open/merge the PRs (workers may not open PRs), then deploy (Last session above).
2. Mico: the cloud setup list below (only needed to use accounts outside the local stack).
3. Then Phase 5 per [[Implementation Phases]], or 4.0a sim speed if Mico picks an option.

## Mico's setup for the cloud project (from [[Accounts and Cloud v1]], ADR-033 to ADR-038)
- **Supabase dashboard → Authentication → URL Configuration:** add `cirku://auth-callback` to Redirect URLs.
- **GitHub OAuth app** (GitHub → Settings → Developer settings → OAuth Apps → New): homepage any Cirku URL; callback `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Authentication → Providers → GitHub, and enable it.
- **Google OAuth client** (Google Cloud Console → APIs & Services: OAuth consent screen, then Credentials → OAuth client ID → Web application): authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Providers → Google, and enable it.
- For local OAuth testing only: register `http://127.0.0.1:54321/auth/v1/callback` too and put the IDs/secrets in the git-ignored env as `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID/SECRET` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/SECRET`, then set `enabled: true` in `supabase/config.jsonc`.
- **Done 2026-12-16 (Mico: "push it to Supabase"):** all 8 migrations applied to the cloud project; Edge Functions `share` (no JWT) and `delete-account` deployed. Checked: signed-out reads of `projects` are denied; `share` answers 404 for an unknown slug.
- Host `apps/share-page/` (`npm run build -w @cirku/share-page`, any static host) and set `VITE_SHARE_BASE_URL` (e.g. `https://<host>/p/`) in the app build env; the page needs the same Supabase URL + publishable key, and the host must serve `index.html` for `/p/*`. Download buttons point at GitHub Releases latest.
- Confirm the placeholder limits in `cirku_limits()` (ADR-038).

## Blockers / waiting on Mico
- Cloud setup above. Limits are placeholders.
- **Sim speed 0.3–0.4× (target 0.9×)** (4.0a): (a) accept for now; (b) optimise avr8js; (c) WASM AVR core; (d) re-measure on an idle machine. Which one?
- Regulator choice to confirm: below dropout the output **follows IN − dropout** instead of switching off.
- Bench supply choices from 3.11 still open: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off.
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- **Script behaviours** in custom parts are still inert (ADR-026).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Known gaps (Phase 4)
- Edited custom parts are not re-uploaded automatically. Unused model files in storage are not cleaned up.
- Unlisted parts can be listed by someone who knows the owner's user id (they are readable by id by design).
- `tauri dev` registers `cirku://` to the dev build in HKCU (Windows); an installed build re-registers it.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d), sim worker 4.0a/4.0b (PR #19).
- `phase-4/cloud`: steps 4.1–4.9, pushed, `main` merged in; PR to `main` waiting for Mico.
