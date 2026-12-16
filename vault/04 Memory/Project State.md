---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 4 — Supabase backend.** All steps done: 4.0a (web worker PR #19, sim speed on `phase-4/sim-speed`, ADR-041), 4.0b (PR #19), 4.1–4.9 accounts and cloud (PR #20), sign-out confirmation (PR #21), storage cleanup (PR #22, deployed to Supabase), part re-upload (PR #24, ADR-040). See [[Implementation Phases#Phase 4 — Supabase backend]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Claude (Opus 5.5), Orca worker: **4.0a sim speed** on `phase-4/sim-speed` (Mico chose "optimise first, WASM plan if it falls short"). Target met, no WASM plan needed.
- World project (50 parts, Uno + PIR + DHT22, plus a Mega and a Nano running Blink): **1.00× real time** in the release app, was 0.55× in the same session; ~1.19× max (headroom). High 92 / 136 fps while running (≥ 60). Node benchmark 2.32× vs `origin/main`. Numbers: [[Perf Check 50 Parts#Step 4.0a follow-up: sim speed, avr8js optimised (2026-12-16)]]; decision ADR-041.
- Changes: generated table-decoded avr8js instruction loop (`tools/avr/gen-fast-instruction.mjs`), tick only when due, session core and part bridge skip unchanged work. Outputs identical (opcode-level, firmware-level and golden whole-snapshot tests).
- **Bug fixed on the way:** every ATmega2560 (Mega) sketch was boot-looping (data space 0x100 bytes too small). Mega Blink now blinks.
- New: `tools/perf/sim-bench.mjs` (repeatable Node benchmark, `--baseline <checkout>` / `--ab` / `--digest`), fixtures with the app's compiled perf sketch and Blink hexes.

Earlier the same day: Claude (Opus 5.5), Orca worker: **updating an uploaded part** on `phase-4/part-reupload`, ADR-040.
- An edited cloud part shows an orange **Changed** badge; its visibility menu has **Upload new version** on top (approved design, [[Accounts and Cloud v1]] section D). Changed = the local package's SHA-256 differs from the uploaded one.
- Each version is its own file `parts/<uid>/<part_id>/<sha256>.cirkupart`; the old one is removed by storage cleanup once no row refers to it. Projects and share links keep their embedded copy.
- 36 RLS/integration tests pass on the local stack (5 new); checked in the app (frontend in headless Edge against the local stack), screenshot `06 Design/assets/phase-4-part-reupload.png`. Nothing deployed.
- **To deploy (Mico), after storage cleanup's list below:** `npx supabase db push` (adds migration `20261216200000_part_reupload.sql`), then a new app build. No Edge Function changes.

Earlier, 2026-12-16 — Claude (Opus 5.5), Orca worker: **storage cleanup** (no UI) on `phase-4/storage-cleanup`, ADR-039.
- Deleted projects', versions', models' and parts' files are queued by triggers and removed by the new `storage-cleanup` Edge Function (Storage API), only when nothing of the owner still refers to them; queued files stop counting in Settings → Account at once.
- `share` now signs only the owner's files. 31 RLS/integration tests pass on the local stack; nothing deployed.
- **To deploy (Mico):** `npx supabase db push` (migration `20261216190000_storage_cleanup.sql`), `npx supabase functions deploy storage-cleanup --no-verify-jwt`, `npx supabase functions deploy share --no-verify-jwt`, then a new app build. Optional: a schedule POSTing to `/functions/v1/storage-cleanup` with the secret key.

## Next step
1. Mico: merge `phase-4/sim-speed` (PR #25).
2. Mico: deploy part re-upload if not done yet: `npx supabase db push` (migration `20261216200000_part_reupload.sql`), then a new app build.
3. Mico: the cloud setup list below (only needed to use accounts outside the local stack).
4. Then Phase 5 per [[Implementation Phases]].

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
- Regulator choice to confirm: below dropout the output **follows IN − dropout** instead of switching off.
- Bench supply choices from 3.11 still open: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off.
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- **Script behaviours** in custom parts are still inert (ADR-026).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Known gaps (Phase 4)
- Sim speed measured on the busy dev laptop only (26–31 % background); not on the UHD 620 laptop or macOS/Linux. More boards or busier sketches may drop below real time; next lever is lazy avr8js timers (ADR-040).
- To check: every board's part bridge steps every interactive part of the project (3× the part work with 3 boards), and part visuals are merged with the last board's bridge winning. Not changed (outputs had to stay identical).
- Edited custom parts are not re-uploaded automatically. Unused model files in storage are not cleaned up.
- Unlisted parts can be listed by someone who knows the owner's user id (they are readable by id by design).
- `tauri dev` registers `cirku://` to the dev build in HKCU (Windows); an installed build re-registers it.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d), sim worker 4.0a/4.0b (PR #19), accounts and cloud 4.1–4.9 (PR #20), sign-out confirmation (PR #21), storage cleanup (PR #22).
- `phase-4/sim-speed`: 4.0a sim speed (ADR-041), from `main` b9b9037 (`main` 1c6468c merged in), pushed; PR to `main` waiting for Mico.
- `phase-4/sim-remeasure` (idle re-measure note, not merged) is superseded by `phase-4/sim-speed`'s numbers.
