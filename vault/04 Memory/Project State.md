---
tags: [memory, state]
updated: 2026-12-15
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 2 — First board runs** (in progress: engine steps **2.1–2.3** done on branch `phase-2/sim-engine`; UI steps 2.4–2.9 awaiting UI specification approval per ADR-015). Phase 1 merged into `main` (PR #8). See [[Implementation Phases#Phase 2 — First board runs (the "blink" milestone)]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-15 — Gemini 4 Neon (High): Built Phase 2 simulation engine (steps **2.1**, **2.2**, **2.3** — pure engine, zero `.vue` files modified) on branch `phase-2/sim-engine`.
- **2.1 (`@cirku/sim-core`)**: Added typed `SimEventBus` (`pin:change`, `uart:tx`, `uart:rx`, `adc:read`, `pwm:change`), deterministic `SimScheduler` (fixed `(priority, ASCII id)` device & after-slice hook ordering, sync & async slice execution, `scheduleAt`, `reset`), `VirtualClock.reset()`, and `deriveSeed()` per-device PRNG streams.
- **2.2 (`@cirku/emulators`)**: Added GPL-3.0-compatible `avr8js@0.21.1` (MIT) and `comlink@4.4.2` (Apache-2.0); strict IHEX8/32 parser/encoder; pure `AvrEmulator` supporting **ATmega328P** (Uno/Nano/Pro Mini) and **ATmega2560** (Mega 2560 — Ports A–L, USART0, 16-ch ADC, Timers 0–2; Mega Timers 3–5 & USART1–3 deferred); Comlink worker (`avr.worker.ts` / `avrWorkerApi.ts` / `avrWorkerClient.ts`) & `SimScheduler` adapters (`avrSimDevice.ts`); committed original prebuilt Intel HEX fixtures (`blink-atmega328p.hex` ~1 Hz PB5/D13, `serial-hello-atmega328p.hex` `"hello\n"` @ 9600 baud).
- **2.3 (`@cirku/sim-core` + `@cirku/parts`)**: Recorded ADR-018 (net solver in `packages/sim-core/src/circuit/netSolver.ts`, pure `@cirku/parts/types`) and ADR-019 (emulator/worker boundary). Added top-level `"connectivity"` metadata to `breadboard_170/400/830/part.json`. Implemented union-find net solver with breadboard row strips & power rails, per-net digital levels (`high`/`low`/`pullup_high`/`floating`/`conflict`), Ohm's-law LED current & lit/overcurrent evaluation through series resistors, and typed diagnostics (`short_vcc_gnd`, `driver_conflict`, `voltage_conflict`, `led_no_resistor`, `led_overcurrent`, `invalid_pin`). Added headless Blink+LED end-to-end integration test (`packages/emulators/src/integration.test.ts`).
- Verified `npm run lint`, `npm run typecheck`, `npm test` (30 files, 140 tests), `npm run format:check`, and `npm run build:web`.

Earlier, 2026-12-15 — Claude (Opus 5.5): step **1.8** perf check on branch `phase-1/perf-check` (merged in PR #8). Windows 11 WebView2 release build: 144 fps with 50 parts ([[Perf Check 50 Parts]]).

## Next step
Review and merge `phase-2/sim-engine` into `main`. Once Mico approves the Phase 2 UI descriptions (`phase-2/ui-description`, per ADR-015), implement steps **2.4–2.9** (2D wiring, part behaviours, run controls, serial monitor, Monaco editor, ERC v1) and **2.10–2.11** (local `arduino-cli` compile + toolchain manager). Still pending from Phase 1: macOS/Linux 50-part perf checks (1.8) and installer double-click `.cirku` verification (1.6).

## Blockers / waiting on Mico
- Review/merge `phase-2/sim-engine` and approve Phase 2 UI descriptions (`phase-2/ui-description`, ADR-015) before starting 2.4–2.9 UI work.
- Optional GitHub CLI (to open PRs from the PC).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Optionally confirm ADR-012 (shadcn-vue) and ADR-013 (custom SVG wiring).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved), the guest-image question in [[Linux Board Simulation]], and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork`: merged into `main` (PR #1).
- `phase-1/editor-shell` (PR #3), `phase-1/place-parts` (PR #4), `phase-1/save-open` (PR #5), `phase-1/inspector-edit` (PR #7), `phase-1/perf-check` (PR #8): merged into `main`.
- `phase-2/sim-engine`: Phase 2 pure simulation engine (steps 2.1, 2.2, 2.3 + Blink/LED E2E test), pushed to `origin`.
- `phase-2/ui-description`: Phase 2 UI written descriptions (ADR-015).
