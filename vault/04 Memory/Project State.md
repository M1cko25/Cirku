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
2026-12-15 — Claude (Opus 5.5): step **1.8** perf check on branch `phase-1/perf-check`. Added `tools/perf/make-perf-project.mjs` (writes a deterministic 50-part `.cirku` to `apps/desktop/perf/`). Windows 11 WebView2 release build: 144 fps (screen limit) with 50 parts, all models loaded. Results in [[Perf Check 50 Parts]]. macOS and Linux not run (no machines).

Earlier, 2026-12-15 — Gemini 4 Neon (High): Implemented Part Inspector v1 (step **1.7**) on branch `phase-1/inspector-edit`. Added typed property metadata table covering all 79 part manifests + 6 LED color swatches (`packages/parts/src/propertyMeta.ts`), undoable `duplicate_part` command (`packages/project-api`), runtime LED lens tinting (`M_LED_Lens` / `lens` mesh) + `pin_<id>` 3D pin-hover highlight marker + quaternion yaw degree helpers (`packages/scene`), pure SI unit/prefix parsing & formatting (`apps/desktop/src/services/propertyUnits.ts`), duplicate naming & payload helpers (`partPlacement.ts`), shadcn-vue `Switch` & `Select` primitives, editable `PartInspector.vue` / `PartPropertiesSection.vue` / `PartPinsSection.vue` (duplicate-name amber note, Rotation in degrees, unit-aware number inputs with red invalid feedback, choice dropdowns, switches, LED color swatches, modified dots + hover Reset to default, grey read-only hardware facts, custom pin labels + 3D pin hover highlight, Duplicate `Ctrl+D` + Delete actions), and wired `ViewportContainer.vue` and `useEditorShortcuts.ts`. Verified `npm run lint`, `npm run typecheck`, `npm test` (26 files, 114 tests), `npm run format:check`, `npm run build:web`, `npm run dev:web` (138 fps, zero console errors), and native Windows `npm run dev`. Saved verified LED inspector screenshot to `vault/06 Design/assets/phase-1-part-inspector.png`.

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Save and Open v1 (step **1.6**, partial: installer double-click file association left to verify from CI installers) on branch `phase-1/save-open`, merged into `main` (PR #5).

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Part Placement v1 (step **1.4**) on branch `phase-1/place-parts`, merged into `main` (PR #4).

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Editor Shell v1 (steps **1.2** and **1.3**) on branch `phase-1/editor-shell`, merged into `main` (PR #3).

Earlier, 2026-12-15 — Claude (Opus 5.5): Phase 1 on branch `phase-1/editor` (1.1 project file format v1, 1.5 Project API + undo/redo, ADR-015/016/017) and Phase 0 scaffold merged to `main` (PR #1).

## Next step
Run the 1.8 check on macOS (WKWebView) and Linux (WebKitGTK) with `tools/perf/make-perf-project.mjs`, and verify `.cirku` double-click from the CI installers (1.6). Then Phase 1 exit gate and Phase 2.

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
- `phase-1/place-parts`: merged into `main` (PR #4; step 1.4).
- `phase-1/save-open`: merged into `main` (PR #5; step 1.6, partial: installer double-click left to verify).
- `phase-1/inspector-edit`: merged into `main` (PR #7; step 1.7).
- `phase-1/perf-check`: step 1.8 tool and Windows result.
- `phase-1/inspector-edit`: Phase 1 editable part inspector, LED lens tinting, pin labels & hover highlight, duplicate/delete (step 1.7), pushed to `origin`.
