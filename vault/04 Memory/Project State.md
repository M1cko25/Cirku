---
tags: [memory, state]
updated: 2026-12-15
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 0 — Groundwork** (in progress). See [[Implementation Phases#Phase 0 — Groundwork]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-15 — Claude (Opus 5.5): Phase 0 scaffold on branch `phase-0/groundwork`. npm workspaces monorepo, `apps/desktop` (Vue 3 + Vite 8 + Router + Pinia + Tailwind 4 + TresJS test scene), `src-tauri` (Tauri 2), 8 packages each with a test, ESLint/Prettier/vue-tsc, `supabase/` config, `.env.example`, GitHub Actions CI (check + 3-OS installer builds). Tests, lint, typecheck and the Vite build pass locally; the scene renders in a browser. Then Rust 1.100 installed (Mico's OK) and `npm run dev` opens the desktop window on Windows (0.4 done). Supabase linked by Mico and checked (0.6); 0.8 decided (ADR-012, ADR-013); 0.9 webview check passes on Windows. Supabase env switched to the publishable key; new skill [[connect-supabase]]. ADR-011 (npm).

Earlier, 2026-12-15 — Claude (Opus 5.5): switched the whole plan to desktop-only. Updated [[Product Plan]], [[Tech Stack]],
[[Architecture]], [[Implementation Phases]] (re-timed: local compile in 2.10–2.11, Pi script level in 5.8–5.11,
signed installers in Phase 7, full Linux in QEMU in Phase 8), [[ERD]] + `cirku.dbml` (compile tables and `builds`
bucket removed, `custom_parts` added), [[Open Questions]], [[3D Asset Plan]] (wave 5 now feeds Phase 5), `AGENTS.md`,
[[tauri-command]], [[Glossary]]. New ADR-008 (desktop-only); ADR-007 (Linux boards, [[Linux Board Simulation]]) accepted and amended; ADR-003 superseded.
Before that, the same day: 3D asset waves 0–5 (82 models; Pi 4 B and Pi 5 in [[3D Assets Wave 5]]).

Later the same session: ADR-009, bundle the AVR compiler in the installer; how-to in [[bundle-arduino-toolchain]]. Then ADR-010: Cirku is open source in a public GitHub repo (licence still open).

## Next step
Phase 0 is done except things only Mico or other machines can do: open the PR so CI runs (0.7), GitHub settings (0.1), run the macOS/Linux CI installers to finish 0.9. Then **Phase 1.1**: zod schema v1 in `project-format`.

## Blockers / waiting on Mico
- Optional GitHub CLI (to open PRs from the PC).
- Confirm the MIT licence the repo was created with ([[Open Questions]] 2).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Open the Phase 0 PR (no `gh` on the PC). Optionally confirm ADR-012 (shadcn-vue) and ADR-013 (custom SVG wiring).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), now with item 2 narrowed to the licence choice, plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved) and the guest-image question in [[Linux Board Simulation]] and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork`: Phase 0 scaffold, PR to `main`.
