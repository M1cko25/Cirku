---
tags: [memory, state]
updated: 2026-12-16
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 3 — Parts and world** (in progress on branch `phase-3/parts-world`: steps **3.0, 3.1, 3.2, 3.3, 3.4** done; **3.5** engine done & headless Phase 3 exit-gate passing; **3.5** path/time UI and **3.6–3.9** awaiting Mico's approval of [[World and Custom Parts v1]] per ADR-015). Phase 2 merged into `main` (PR #11). See [[Implementation Phases#Phase 3 — Parts and world]].
Cirku is **desktop-only** (Tauri app for Windows, macOS, Linux), same stack ([[Decisions]] ADR-008), **npm workspaces** (ADR-011).

## Last session
2026-12-16 — Gemini 4 Neon (High): Built Phase 3 Part 1 (steps **3.0, 3.1, 3.2, 3.3, 3.4, 3.5 engine**, vendored Adafruit DHT/SSD1306 libraries, headless Phase 3 exit-gate tests, and ADRs 020–024) on branch `phase-3/parts-world`, keeping strict ADR-015 UI boundaries (no unapproved Phase 3 panels/screens).
- **3.0 (One wire end per pin/hole)**: Extracted pure breadboard geometry to `@cirku/parts/breadboard` (ADR-020); added occupancy validation (wires + snapped part legs) in `packages/project-api/src/occupancy.ts` and `add_wire`; wired 3D wire-tool red highlight, `not-allowed` cursor, and `"Already connected — use another hole in this row"` tooltip in `@cirku/scene` + `@cirku/desktop`; legacy `.cirku` files with doubled holes open cleanly with Problems warnings.
- **3.1 (Part SDK v1)**: Added `@cirku/parts/sdk` (Zod `PartManifestSchema` + pure deterministic `PartBehaviour` contract) with ESLint determinism guard (ADR-021); validated all **79** existing `part.json` manifests (0 errors, 0 unregistered `PROPERTY_META` keys); wrote [[add-a-part]] skill and indexed it in [[Skills Index]].
- **3.2 (Sensors)**: Implemented pure deterministic behaviours in `@cirku/parts/behaviours` for **DHT22/DHT11** (cycle-accurate one-wire timing), **LDR** (lux→ADC divider voltage), **PIR** (FOV/range/hold/retrigger), **HC-SR04** (343 m/s raycast trigger→echo), and **soil moisture** (ADC + comparator).
- **3.3 (Actuators/displays + 3D bindings)**: Implemented **relay** (coil switching COM/NO/NC live in `solveCircuit`), **servo** (1–2 ms / 50 Hz pulse→angle), **buzzer** (tone frequency/active state + optional Web Audio in `apps/desktop/src/services/buzzerAudio.ts`), **SSD1306 OLED** (I2C 128×64 framebuffer), and **NeoPixel** (WS2812 bit timing→RGB array). Added hardware `AVRTWI` + `AvrPartRuntimeBridge` in `@cirku/emulators` (ADR-023) and live 3D visual bindings in `@cirku/scene` (`anim_horn`, `light_power`/`light_status`, live OLED `DataTexture`, NeoPixel pixel emissives) with zero `.glb`/`.blend` edits.
- **3.4 & 3.5 engine (`@cirku/sim-core`)**: Added deterministic `EnvironmentModel` (global ambient + nested box/sphere zones, ADR-022), `WalkingPersonAgent` (waypoint path + default demo path + cylinder/AABB raycast colliders), `DayNightCycle` (accelerated time scale driving light/temperature), and unified `WorldSimulation` implementing `WorldContext`.
- **Vendored libraries & Phase 3 headless exit gate**: Vendored 5 official Adafruit libraries (GPL-3.0 compatible: `DHT_sensor_library@1.4.7` MIT, `Adafruit_Unified_Sensor@1.2.0` Apache-2.0, `Adafruit_SSD1306@2.5.18` BSD-3-Clause, `Adafruit_GFX_Library@2.0.1` BSD-2-Clause, `Adafruit_BusIO@1.17.4` MIT) into `apps/desktop/src-tauri/resources/arduino-libraries/` and wired `--libraries` in `compile.rs` + `tauri.conf.json` (ADR-024). Verified live offline `arduino-cli` compile of real Uno PIR+DHT22 and SSD1306 sketches plus deterministic headless simulation (`phase3ExitGate.test.ts` — PIR `0→1→0`, DHT22 day/night temperature delta `>8 °C`, identical serial output across same-seed runs, and SSD1306 pixel/text framebuffer verification).
- Recorded **ADR-020** through **ADR-024** in [[Decisions]]. Verified `npm run lint`, `npm run typecheck`, `npm test` (44 files, 210 tests), `npm run format:check`, `npm run build:web`, `cargo test`, and `cargo clippy --all-targets -- -D warnings`.

## Next step
Review and merge `phase-3/parts-world`, then once Mico approves [[World and Custom Parts v1]] (ADR-015), implement the remaining Phase 3 steps: **3.5** path/time UI, **3.6** Environment panel, **3.7** Model import pipeline (GLB/glTF/OBJ/STL), **3.8** Model setup screen, and **3.9** Custom parts (`spec.json` builder & `.cirkupart`).

## Blockers / waiting on Mico
- Review/merge `phase-3/parts-world` and approve [[World and Custom Parts v1]] (ADR-015) before starting 3.5 UI and 3.6–3.9.
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- Phase 1 follow-ups still pending on non-Windows hardware: macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` verification (1.6).
- Supabase is linked; `.env` in the repo root. Docker Desktop only if we want `supabase start` locally (0.6).
- Four product questions in [[Open Questions]] (audience, business model, first board, team size), plus code signing (still open). Work proceeds on the working defaults.
- Review of wave 5 ([[3D Assets Wave 5]]; waves 0–4 approved), the guest-image question in [[Linux Board Simulation]], and the defaults in ADR-006 (asset licence still TBD).

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: clone works as usual, but a local `git init` must use `--object-format=sha256`.
- `phase-0/groundwork` (PR #1), `phase-1/editor-shell` (PR #3), `phase-1/place-parts` (PR #4), `phase-1/save-open` (PR #5), `phase-1/inspector-edit` (PR #7), `phase-1/perf-check` (PR #8), and Phase 2 (PR #11): merged into `main`.
- `phase-3/plan`: Phase 3 plan and [[World and Custom Parts v1]] UI description.
- `phase-3/parts-world`: Phase 3 Part 1 (steps 3.0–3.4, 3.5 engine, vendored Adafruit DHT/SSD1306 libs, headless exit-gate tests, ADR-020..ADR-024), pushed to `origin`.
