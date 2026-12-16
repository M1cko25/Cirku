---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 3 — Parts and world**: steps **3.0–3.10** are merged into `main` (PR #14). Step **3.11 bench power supply is done** on branch `phase-3/bench-psu` (pushed), waiting for Mico's review and PR. See [[Implementation Phases#Phase 3 — Parts and world]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Claude (Opus 5.5), Orca worker: **step 3.11 bench power supply** on `phase-3/bench-psu` (origin/main merged in first).
- Part `power/bench_psu` (0–30 V, 0–5 A, `v_set` 5 V, `i_limit` 1 A, `output_on`), Blender builder `build_bench_psu`, GLB + thumbnail.
- CV/CC in the net solver (ADR-029): nodal analysis for resistor loads + LED currents, bisection for CC, shorts give the limit at 0 V.
- 3D: red 7-segment V/A readouts (live while running, set values when stopped), CV/CC/OUTPUT lights, knobs turn with the mouse wheel while running (Shift = fine), OUTPUT button click toggles the output.
- Inspector Output section (sliders, number fields, switch, 3.3/5/9/12 V, live V · A · W tiles with CV/CC badge). Checked in `npm run dev` over CDP: 13.6 mA in CV, CC at 3.10 V / 5 mA with the LED dimmed. Screenshot `06 Design/assets/phase-3-bench-psu.png`. Details in [[Handoff Log]].

## Next step
1. Mico: review `phase-3/bench-psu` (and the choices listed in [[Bench Power Supply v1#Built (step 3.11, 2026-12-16)]]), then open/merge the PR (workers may not open PRs).
2. Then Phase 4 per [[Implementation Phases]].

## Blockers / waiting on Mico
- Bench supply choices to confirm: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off. Boards draw no modelled current yet (an Uno on the supply shows 0 A) — wanted?
- **Speed while the simulation runs:** 23–35 fps on High with one Uno running (AVR sim on the main thread). Proposal: simulation loop in a Web Worker (Phase 4 or a 3.x follow-up?).
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- **Script behaviours** in custom parts are validated but inert until a lockstep worker protocol exists (ADR-026).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Supabase is linked; `.env` in the repo root. Docker Desktop only for `supabase start` (0.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 `phase-3/parts-world` (PR #14).
- `phase-3/bench-psu`: step 3.11 (on top of `main` after PR #14), pushed; PR to `main` waiting for Mico.
