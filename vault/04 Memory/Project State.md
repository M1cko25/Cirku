---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 3 — Parts and world** (in progress on branch `phase-3/parts-world`: steps **3.0, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8** done; remaining: Stage B — **3.9** Custom Part Builder + sandboxed worker scripts + `$APPDATA/custom-parts/`, **3.10** Settings → Graphics Low/Medium/High/Auto + 50-part World perf check in [[Perf Check 50 Parts]], final Phase 3 exit-gate verification & screenshots). Phase 2 merged into `main` (PR #11). See [[Implementation Phases#Phase 3 — Parts and world]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Gemini 4 Neon (High): Completed Phase 3 Screens **Stage A** (merged `origin/phase-3/plan`, built approved [[World and Custom Parts v1]] sections A–D: steps **3.5 (UI), 3.6, 3.7, 3.8**) on branch `phase-3/parts-world`:
- **Merge `origin/phase-3/plan`** (`9b871c7`): cleanly merged approved [[World and Custom Parts v1]] (with section F Low graphics option and step 3.10) into `phase-3/parts-world`; verified unique sequential ADRs (`ADR-001`–`ADR-024`) with zero duplicates.
- **3.5 (UI) & 3.6 — World Panel, Environment Zones, Day/Night & Walking-Person UI** (`1e26c5e`):
  - Extended `@cirku/project-format` `environmentSchema` backwards-compatibly (`soilMoisturePct`, `dayNight`, `zones`, `people`) and added 7 undoable Project API commands in `packages/project-api/src/commands/world.ts` (`update_environment`, `add_zone`, `update_zone`, `remove_zone`, `add_person`, `update_person`, `remove_person`) with full round-trip + persistence tests (`world.test.ts`, `api.test.ts`).
  - Added **WORLD** (sun icon) to `LeftRail.vue`, `WorldPanel.vue`, and `SparklineChart.vue`: 24 h time-of-day slider with sun/moon icon, Day length presets (`Real 24 h`, `10 min`, `1 min`, `Custom`), Day/night switch driving 3D scene lighting (`computeDayNightLighting`), Zones list (+ Add zone, translucent 3D box with 6 draggable orange resize handles), live-editable Temp/Humidity/Light/Soil sliders + number inputs + 60-second SVG sparklines synced live into `WorldSimulation` while running, and People list (+ Add person, grey 3D figure, Draw path floor clicking with Enter to finish, drag dots, right-click delete dot, Slow walk/Walk/Run, Loop/back-and-forth, pause & eye visibility).
  - Added live sensor reading tiles (e.g. `24.6 °C · 51 %`) and `"Environment here"` active-zone readout to `PartInspector.vue` while running/paused.
- **3.7 & 3.8 — Model Import Web Worker, Meshopt Compression & Model Setup** (`1c1f46b`):
  - Added MIT (GPL-3.0-compatible) dependencies in `@cirku/scene`: `@gltf-transform/core@4.5.1`, `@gltf-transform/extensions@4.5.1`, `@gltf-transform/functions@4.5.1`, `meshoptimizer@1.3.0`.
  - Built pure conversion/validation pipeline + dedicated Web Worker (`packages/scene/src/{modelImport.ts,modelImport.worker.ts,modelImportClient.ts,modelImport.test.ts}`): GLB/glTF/OBJ/STL → centered, floor-seated (`Y = 0`), Meshopt-compressed GLB (`EXT_meshopt_compression`), `MeshoptDecoder` wired into `modelCache.ts`, 50 k triangle budget warning, STL/OBJ unit conversion (`mm`/`cm`/`m`/`in`) with live size preview, and local AABB collider generation.
  - Added backwards-compatible `scene.models` schema, 3 undoable commands (`add_model`, `update_model`, `remove_model`), `Platform.readBinaryFile` (+ `fs:allow-read-file` capability), File → **Import model…**, Explorer drag-and-drop onto viewport, `ModelImportDialog.vue`, ScenePanel **Models** list (room models locked by default), `ModelInspector.vue`, 3D scene rendering + surface snapping + unlocked gizmo transform, `WorldSimulation` room/obstacle collider sync (HC-SR04/PIR), and full-window `ModelSetupScreen.vue` + `ModelSetupViewport.vue` (Surfaces, Zones, Mount points, Moving parts with live preview slider, General settings, sidecar `.cirku-model.json` save).
- Verified `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (49 files, 236 tests), `npm run build:web`, `cargo check`, `cargo test` (7/7), and `cargo clippy --all-targets -- -D warnings`.

## Next step
Start Phase 3 **Stage B** on `phase-3/parts-world`:
1. **3.9 Custom parts**: `spec.json` geometry DSL in `packages/parts/src/spec/`, in-app Part Builder (worker → GLB, pin placement for user GLBs, checklist, badges), sandboxed behaviour worker, `.cirkupart` zip export/import, and `$APPDATA/custom-parts/` persistence.
2. **3.10 Graphics quality & 50-part World perf check**: Settings → Graphics (`Low · Medium · High · Auto` with 30 fps 5 s auto step-down + status bar fps tooltip/undo note) and 50-part World benchmark in [[Perf Check 50 Parts]], followed by final Phase 3 exit-gate verification, ADRs, and screenshots (`phase-3-world.png`, `phase-3-part-builder.png`).

## Blockers / waiting on Mico
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Phase 1 follow-ups still pending on non-Windows hardware: macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` verification (1.6).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved), the guest-image question in [[Linux Board Simulation]], and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork` (PR #1), `phase-1/editor-shell` (PR #3), `phase-1/place-parts` (PR #4), `phase-1/save-open` (PR #5), `phase-1/inspector-edit` (PR #7), `phase-1/perf-check` (PR #8), and Phase 2 (PR #11): merged into `main`.
- `phase-3/plan`: Phase 3 plan and approved [[World and Custom Parts v1]] UI description (merged into `phase-3/parts-world`).
- `phase-3/parts-world`: Phase 3 Part 1 (3.0–3.5 engine) + Stage A (3.5 UI, 3.6, 3.7, 3.8), pushed to `origin`.
