---
tags: [memory, state]
updated: 2026-12-15
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 1 — Editor skeleton** (in progress). Phase 0 merged to `main` (PR #1). See [[Implementation Phases#Phase 1 — Editor skeleton]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-15 — Gemini 4 Neon (High): Built Part Placement v1 (step **1.4**) on branch `phase-1/place-parts` (based on `main` after PR #3 merged Editor Shell v1). Exported GLB model URLs from `@cirku/parts`; added cached `GLTFLoader` (`modelCache.ts`), light-grey loading / red-outlined error stand-ins, orange selection & grey hover outlines, orange landing footprint, floor-clamped grid & upward-surface raycast snapping (`placementMath.ts`), 3-arrow Move (`G`) & 15°-snapped Rotate (`R`) `TransformControls`, and direct surface-slide dragging in `@cirku/scene`. Wired pointer drag-to-place (card orange outline, dark cursor tooltip, `R` 90° rotate, `Shift` free placement, `Esc` cancel), double-click center-of-view drop, `PlacingInspector` (thumbnail, pins, shortcuts, no auto-wire), live cm inspector updates during drag, one-undo-step `move_part`, Problems tab model-load errors, and readable Raspberry Pi card names (`Raspberry Pi 4 B compatible`, `Raspberry Pi 5 compatible`) in `@cirku/desktop`. Verified 21 placed parts at 144 fps, `npm test` (20 files, 72 tests), `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build:web`, `npm run dev:web`, and `npm run dev` on Windows 11, and saved `vault/06 Design/assets/phase-1-part-placement.png`.

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Editor Shell v1 (steps **1.2** and **1.3**) on branch `phase-1/editor-shell`, merged into `main` (PR #3).

Earlier, 2026-12-15 — Claude (Opus 5.5): Phase 1 on branch `phase-1/editor` (1.1 project file format v1, 1.5 Project API + undo/redo, ADR-015/016/017) and Phase 0 scaffold merged to `main` (PR #1).

## Next step
Review and merge `phase-1/place-parts` into `main`, then start **1.6** (local `.cirku` save/open via Tauri dialog + fs plugins, autosave/crash recovery, recent files) or **1.7** (inspector property editor & custom pin labels).

## Blockers / waiting on Mico
- Optional GitHub CLI (to open PRs from the PC).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Optionally confirm ADR-012 (shadcn-vue) and ADR-013 (custom SVG wiring).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved) and the guest-image question in [[Linux Board Simulation]] and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork`: merged into `main` (PR #1).
- `phase-1/editor-shell`: merged into `main` (PR #3; includes 1.1–1.3, 1.5).
- `phase-1/place-parts`: Phase 1 3D part placement (step 1.4), pushed to `origin`.
