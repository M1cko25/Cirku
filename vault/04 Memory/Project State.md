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
2026-12-15 — Gemini 4 Neon (High): Built Editor Shell v1 (steps **1.2** and **1.3**) on branch `phase-1/editor-shell` (based on `origin/phase-1/editor`). Initialized shadcn-vue (Reka UI + Lucide) in `apps/desktop` with Cirku light design tokens and offline Inter / JetBrains Mono fonts (`@fontsource-variable/*`). Separated `apps/desktop/src/components/`, `types/`, and `services/` per ADR-017. Extended `@cirku/parts` with resolved thumbnails, `@cirku/project-format` with the `front` camera preset, `@cirku/project-api` + `useProjectStore` with `setCamera` and revision-based dirty tracking, and `@cirku/scene` with `CirkuViewport` (distance-faded 1 cm metric shader grid, shadows, `OrbitControls`, 300 ms animated Perspective/Top/Front/Focus/Home transitions, and synchronous resize tracking). Verified `npm run dev:web`, `npm run dev` (native `cirku.exe` on Windows 11 / WebView2), `npm run build:web`, `npm test` (55 tests), `npm run lint`, `npm run typecheck`, `npm run format:check`, and captured `vault/06 Design/assets/phase-1-editor-shell.png`.

Earlier, 2026-12-15 — Claude (Opus 5.5): Phase 1 on branch `phase-1/editor` (based on `main`). 1.1 project file format v1 and 1.5 Project API + undo/redo done. Mico approved [[Editor Shell v1]] (ADR-015), ADR-016 (ReUI as visual reference), and ADR-017 (folder structure).

Earlier, 2026-12-15 — Claude (Opus 5.5): Phase 0 scaffold on branch `phase-0/groundwork`, merged to `main` (PR #1).

## Next step
Review and merge `phase-1/editor-shell` into `phase-1/editor`, then start **1.4** (load part GLB models from `@cirku/parts`, drag parts from `PartsPanel` into the 3D scene, transform gizmo for Move/Rotate, and Rapier raycast grid/surface snapping) or **1.6** (local `.cirku` save/open via Tauri dialog + fs plugins and autosave).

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
- `phase-1/editor`: Phase 1 base branch (1.1, 1.5, approved UI docs).
- `phase-1/editor-shell`: Phase 1 editor shell and 3D viewport (1.2, 1.3), pushed to `origin`.
