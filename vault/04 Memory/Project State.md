---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 4 — Supabase backend**, starting with the two speed/correctness steps 4.0a and 4.0b on branch
`phase-4/sim-worker` (pushed, from `origin/main` 13d0f6d). Phases 0–3 and step 3.11 (bench supply) are merged
into `main`. See [[Implementation Phases#Phase 4 — Supabase backend]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Claude (Opus 5.5), Orca worker: **4.0a (partial) and 4.0b (done)** on `phase-4/sim-worker`.
- **4.0a** (ADR-031): the whole simulation (AVR emulators, Part SDK bridges, world, circuit solve) runs in one
  Web Worker (`apps/desktop/src/sim/`); the main thread renders and sends input. Release build, same-day
  before → after on the 50-part world perf project: **High while running 28–32 → 70–92 fps** (target ≥60: met);
  **sim 0.17–0.20× → 0.31–0.37×** (target ≥0.9×: not met). Deterministic (tests through the worker core).
  Run/Pause/Step/Stop, edit lock, serial, board LEDs, pin readings, walking person checked over CDP in the
  release build and `npm run dev`. Results: [[Perf Check 50 Parts#Step 4.0a: simulation in a Web Worker]].
- **4.0b** (ADR-032): buck and 7805 outputs are off when IN is unpowered, regulate when IN − OUT ≥ dropout,
  otherwise follow IN − dropout. Bench supply → buck → LED works; unpowered buck → LED off.

## Next step
1. Mico: review `phase-4/sim-worker` and answer the open questions below, then open/merge the PR (workers may not open PRs).
2. Then 4.1 (Supabase migrations) per [[Implementation Phases]]; the 4.2–4.9 UI in [[Accounts and Cloud v1]] needs Mico's approval first.

## Blockers / waiting on Mico
- **Sim speed 0.3–0.4× (target 0.9×).** The worker is ~99 % busy and ~70 % of that is avr8js itself
  (instruction decode, `cpu.tick`, timers); the same core in Node reaches 0.63–0.73× on this laptop, which was
  also busy with other work during the measurement. Options: (a) accept for now; (b) profile/optimise avr8js
  (fork: cheaper `tick`, skip idle loops), (c) a WASM AVR core (e.g. simavr) behind the same `AvrEmulator`
  API, (d) re-measure on an idle machine first. Which one?
- Regulator choice to confirm: below dropout the output **follows IN − dropout** (realistic) instead of
  switching off. Regulator inputs (and boards) still draw no modelled current from the bench supply.
- Bench supply choices from 3.11 still open: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off.
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- **Script behaviours** in custom parts are still inert (ADR-026); they can now run inside the sim worker.
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Supabase is linked; `.env` in the repo root. Docker Desktop only for `supabase start` (0.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d).
- `phase-4/sim-worker`: steps 4.0a + 4.0b, pushed; PR to `main` waiting for Mico.
