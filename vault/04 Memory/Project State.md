---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 2 — First board runs** — **COMPLETE** on branch `phase-2/screens` (ready for review & PR into `main`; steps **2.1–2.3** already merged via PR #10, steps **2.4–2.11** implemented and verified across Milestone 1 + Milestone 2). See [[Implementation Phases#Phase 2 — First board runs (the "blink" milestone)]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Gemini 4 Neon: Built all Phase 2 screens & local compilation toolchain (**steps 2.4–2.11**) per [[Wiring and Running v1]] on branch `phase-2/screens` (pushed to `origin/phase-2/screens`):
- **2.4 (Wiring & 2D Breadboard):** Through-hole breadboard pin snapping (`packages/scene/src/breadboardSnap.ts`), 3D Wire tool (`W`) with pin/hole hover tooltips, click-to-click bend waypoints, auto colours, 3D jumper cables (`wireGeometry.ts`), Wire Inspector & Nets list, and custom SVG 2D Breadboard view (`Breadboard2DView.vue`, ADR-013) with `3D · Breadboard · Split` switch synced with 3D selection/wiring/live state. Screenshot: `06 Design/assets/phase-2-wiring.png`.
- **2.5 (Interactive Parts & Live Inspection):** Dynamic 3D/2D LED glow from net solver / PWM duty, interactive push button press/hold (`ctrl_cap`, `pressedButtons` in `netSolver.ts`), potentiometer wiper drag & Inspector slider (`ctrl_knob`/`ctrl_screw`, `analogNetVoltages` -> AVR ADC), Part Inspector `Live` badge + `Pins (Live)` levels, and floating pin change badges (`D13 HIGH`).
- **2.6 (Run Controls & Edit Lock):** Top bar **Run** -> green `● Running` pill, **Pause**, **Stop**, **Step**, `MM:SS.mmm` sim clock, speed selector (`0.25×`–`4×`), auto-compile on change, edit lock while active, and live status bar readouts. Screenshot: `06 Design/assets/phase-2-running.png`.
- **2.7 (Serial Monitor & Plotter):** `SerialMonitorPanel.vue` (UART TX/RX, baud selector, timestamps, line endings, side-by-side with Code) and `SerialPlotterPanel.vue` (`Plotter` tab with live SVG multi-series chart, legend, Pause, Clear).
- **2.8 (Monaco Code Tab & `.hex` Fallback):** `MonacoCodeEditor.vue` trimmed to **C++ and Python grammars only** (ADR-020, saving ~3 MB vs full Monaco), default Blink sketch, multi-board switcher, compiler markers + Problems jump-to-line, and `"Upload .hex…"`.
- **2.9 (Electrical Rule Checks v1):** `ercService.ts` surfaces live ERC issues in Problems with count badge and `"Show"` link. Blocking errors (VCC–GND short, driver/voltage conflict, 5 V into 3.3 V pin) block Run; warnings (LED without series resistor, LED overcurrent) surface without blocking Run.
- **2.10–2.11 (Local `arduino-cli` Compile & Toolchain Manager):** Rust Tauri sidecar (`arduino-cli` v1.6.0) + `arduino:avr@1.8.6` prefetch script & CI caching (`.github/workflows/ci.yml`), SHA-256 build cache, GCC diagnostic parser, first-launch AVR copy progress card, ESP32/RP2040 missing-core download dialog (`CoreDownloadDialog.vue`), and **Settings → Compilers** dialog (`SettingsDialog.vue`, `File → Settings…` / `Ctrl+,`) with installed core versions, disk use, Install/Update/Remove via `@cirku/ui` `Platform` (with stateful web/test mocks).
- **Phase 2 Exit Gate verified on Windows:** Blink and button-controlled LED compiled locally offline with `arduino-cli` + `arduino:avr@1.8.6`; headless Vitest verified deterministic timestamped serial output and real compiled button-controlled LED toggling; native `npm run dev` (`cirku.exe`) and `npm run dev:web` verified.

## Next step
Review and merge `phase-2/screens` into `main` (verifying 3-OS GitHub Actions CI installers for Windows, macOS, and Linux). Then begin **Phase 3 — Parts and world** (step **3.1** Part SDK v1, starting with written UI descriptions for Phase 3 screens per ADR-015). Still pending from Phase 1: macOS/Linux 50-part perf checks (1.8) and installer double-click `.cirku` verification (1.6).

## Blockers / waiting on Mico
- Review and merge `phase-2/screens` PR into `main` (and verify GitHub Actions 3-OS CI toolchain prefetch + unsigned installers on macOS/Linux).
- Optional GitHub CLI (to open PRs from the PC).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved), the guest-image question in [[Linux Board Simulation]], and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork` (PR #1), `phase-1/editor-shell` (PR #3), `phase-1/place-parts` (PR #4), `phase-1/save-open` (PR #5), `phase-1/inspector-edit` (PR #7), `phase-1/perf-check` (PR #8), `phase-2/sim-engine` (PR #10): merged into `main`.
- `phase-2/ui-description`: Phase 2 approved UI spec (`Wiring and Running v1.md`).
- `phase-2/screens`: Phase 2 screens, local compile, and toolchain manager (steps 2.4–2.11), pushed to `origin`.
