---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 3 — Parts and world**: all steps **3.0–3.10 are done** on branch `phase-3/parts-world` (pushed). The exit gate was checked in the **release build**: a room model loads, and a PIR and a DHT22 on an Uno react to a walking person and to day/night. Next is a review and PR to `main` by Mico. Phase 2 is merged into `main` (PR #11). See [[Implementation Phases#Phase 3 — Parts and world]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Claude (Opus 5.5), Orca worker: **merged origin/main (PR #15, Phase 2 milestone 2) into `phase-3/parts-world`** so PR #14 can merge. Both feature sets are kept. Phase 3 ADRs are renumbered to 021–028 (main owns ADR-020), and one Settings dialog now has Compilers and Graphics tabs. All checks are green. Details in [[Handoff Log]].

2026-12-16 — Claude (Opus 5.5), Orca worker: Phase 3 **Stage B** (steps 3.9 and 3.10) on `phase-3/parts-world`.
- **3.9 Custom parts** (`374749e`, ADR-026): `spec.json` geometry DSL (`packages/parts/src/spec/`), full-window Part Builder (`PartBuilderScreen.vue`, worker → GLB, pin placement, checklist, "I checked this part"), `.cirkupart` zip, `$APPDATA/custom-parts/` storage with a narrow fs scope, "My parts" chip, "+ New part", badges, right-click Edit / Duplicate / Export / Delete, projects embed used custom parts, behaviours (based on / template / script). Script behaviours are only sandbox-tested (Blob worker, no network/DOM/timers, 1 s limit) and are **inert in the live simulation** (needs a lockstep worker).
- **3.10 Graphics + speed check** (`38875ad`, ADR-027, ADR-028): Settings dialog (File → Settings…, Ctrl+,) with Graphics Low / Medium / High / Auto (default Auto); Auto steps down after 5 s under 30 fps with a status-bar note + Undo; fps readout tooltip opens Settings; profiles in `packages/scene/src/graphics.ts`, rendering only. `tools/perf/make-world-perf-project.mjs` builds the room + person + day/night + 50-part project (also the exit-gate project). Results in [[Perf Check 50 Parts]].
- **Release-build bugs fixed** (they did not show in dev): blank window from an eval-using dependency under the CSP (ADR-028), bundled Arduino libraries not found (`\\?\` paths), per-frame shader recompiles from the walking-person path, frame caps under target on 144 Hz.

## Next step
1. Mico: review `phase-3/parts-world` and open/merge the Phase 3 PR (workers may not open PRs).
2. Decide the open questions below (simulation in a worker, script behaviours, UHD 620 test).
3. Then Phase 4 per [[Implementation Phases]].

## Blockers / waiting on Mico
- **Speed while the simulation runs:** 23–35 fps on High with one Uno running (CPU-bound; the AVR sim shares the main thread with rendering, sim at 0.13–0.5× real time). Proposal: move the simulation loop into a Web Worker. Needs a decision (Phase 4 or a 3.x follow-up?).
- **UHD 620 + 8 GB target not measured** (dev laptop is Alder Lake UHD 48 EU + 64 GB). Needs a real low-end laptop.
- **Script behaviours** (`behaviour.js` in custom parts) are validated but do nothing in the simulation until a lockstep worker protocol exists (ADR-026). Build it, or keep templates + based-on only?
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Phase 1 follow-ups still pending on non-Windows hardware: macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` verification (1.6).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved), the guest-image question in [[Linux Board Simulation]], and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork` (PR #1), `phase-1/editor-shell` (PR #3), `phase-1/place-parts` (PR #4), `phase-1/save-open` (PR #5), `phase-1/inspector-edit` (PR #7), `phase-1/perf-check` (PR #8), Phase 2 (PR #10, PR #11) and Phase 2 milestone 2 `phase-2/screens` (PR #15): merged into `main`.
- `phase-3/plan`: Phase 3 plan and approved [[World and Custom Parts v1]] UI description (merged into `main` via PR #13 and into `phase-3/parts-world`).
- `phase-3/parts-world`: all of Phase 3 (3.0–3.10), with `origin/main` (PR #15) merged in on 2026-12-16; PR #14 into `main` waiting for Mico.
