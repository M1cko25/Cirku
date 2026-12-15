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
2026-12-15 — Gemini 4 Neon (High): Implemented Save and Open v1 (step **1.6**, partial: installer double-click file association left to verify from CI installers) on branch `phase-1/save-open`. Added `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-opener`, and `tauri-plugin-single-instance` (desktop-only) plus `.cirku` `fileAssociations` in `tauri.conf.json`, narrow `capabilities/default.json` permissions (`$APPDATA/recent-files.json`, `$APPDATA/recovery/**`, `$DOCUMENT/Cirku/**`, dialog open/save, window title/close/destroy), and Rust commands in `apps/desktop/src-tauri/src/commands/project_files.rs` (`take_pending_open_files`, `check_recent_files`, `reveal_project_file`) with `#[cfg(target_os = "macos")]` `RunEvent::Opened` and CLI/single-instance `.cirku` forwarding. Extended `ProjectApi.load(doc, { dirty })`, `@cirku/ui` `Platform` (desktop + mock), and added `apps/desktop/src/types/projectFile.ts`, `services/projectFileService.ts`, `stores/projectFiles.ts`, `composables/useProjectFileSession.ts`, shadcn-vue `dropdown-menu`, `FileMenu.vue`, `ProjectFileDialogs.vue`, updated `TopBar.vue`, `EditorShell.vue`, and `useEditorShortcuts.ts`. Verified `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test` (23 files, 89 tests), `npm run build:web`, `cargo check`, `cargo test` (3 tests), `cargo clippy --all-targets -- -D warnings`, `npm run dev:web`, and native `npm run dev` on Windows 11 (confirmed title sync, single-instance CLI `.cirku` open, and `$APPDATA/recent-files.json` write). Saved File menu screenshot to `vault/06 Design/assets/phase-1-save-open.png`.

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Part Placement v1 (step **1.4**) on branch `phase-1/place-parts`, merged into `main` (PR #4).

Earlier, 2026-12-15 — Gemini 4 Neon (High): Built Editor Shell v1 (steps **1.2** and **1.3**) on branch `phase-1/editor-shell`, merged into `main` (PR #3).

Earlier, 2026-12-15 — Claude (Opus 5.5): Phase 1 on branch `phase-1/editor` (1.1 project file format v1, 1.5 Project API + undo/redo, ADR-015/016/017) and Phase 0 scaffold merged to `main` (PR #1).

## Next step
Review and merge `phase-1/save-open` into `main` (and verify `.cirku` double-click file association from the CI-built Windows/macOS/Linux installers to tick 1.6), then describe and build **1.7** (inspector property editor & custom pin labels) per ADR-015.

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
- `phase-1/save-open`: Phase 1 local save/open, recent files, crash recovery (step 1.6, partial: installer double-click left to verify), pushed to `origin`.
