---
tags: [memory, decisions, adr]
---
# Decisions

Architecture Decision Records. Append new ones at the bottom. Template: [[Decision Template]].

## ADR-001 — Stack: Tauri 2 + Vue 3 + Three.js (TresJS) + Supabase
- **Date:** 2026-12-14 · **Status:** accepted · **Decided by:** Mico
- **Context:** First plan proposed React + React Three Fiber, Tauri 2, and a custom Node/Postgres backend.
- **Decision:** Use Vue 3 + Vite for the UI, Three.js via TresJS for 3D, Tauri 2 for desktop, Supabase (Auth, Postgres+RLS, Storage, Edge Functions, Queues, Realtime) for backend and storage.
- **Consequences:** Less custom backend code. Compile workers still need their own container host (Edge Functions can't run toolchains). *(Compile workers dropped by ADR-008: compiling is local.)* R3F-specific libraries are replaced by TresJS/cientos or raw Three.js.

## ADR-002 — Obsidian vault at `Cirku/vault`, agent entry at root `AGENTS.md`
- **Date:** 2026-12-14 · **Status:** accepted · **Decided by:** Claude (Mico asked for a vault agents can use)
- **Context:** The repo root will contain `node_modules`, Rust `target/`, etc., which Obsidian would index if the root were the vault.
- **Decision:** The vault is the `vault/` subfolder, committed with the code. `AGENTS.md` (read by Codex, Cursor, others) and `CLAUDE.md` (imports AGENTS.md) at the root point into it.
- **Consequences:** Docs version with the code; any agent finds them from the root.

## ADR-003 — Web MVP first, desktop kept building
- **Date:** 2026-12-14 · **Status:** superseded by ADR-008 (2026-12-15)
- **Decision:** Launch target for the MVP is the web app; the Tauri build stays green in CI from Phase 0 and ships as a beta. Desktop-only depth (QEMU, serial, local MCP, offline) is Phase 8.

## ADR-004 — No brand logos on part models
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico
- **Context:** Boards like Arduino, Raspberry Pi and Espressif modules carry trademarked logos.
- **Decision:** No brand logos or wordmarks on Cirku's 3D models or uploaded parts; palette names may say "compatible" (e.g. "Uno-compatible").
- **Consequences:** Silkscreen textures use generic text. See [[3D Asset Plan]].

## ADR-005 — Users' own AI can make custom components, saved locally, upload optional
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico
- **Context:** The built-in library (40 parts) will never cover every board, e.g. gizDuino.
- **Decision:** A user's AI (built-in assistant or their own over MCP) creates a part from a datasheet or a prompt as a `.cirkupart` package (part.json + geometry spec + optional behaviour/GLB). Cirku builds the 3D model from the spec in-app. Parts are stored locally; uploading to Supabase is opt-in (private / unlisted / public).
- **Consequences:** The part SDK needs a geometry spec shared by the Blender scripts and an in-app builder; sandboxed behaviour scripts; new MCP commands; a `parts` bucket and `custom_parts` table; moderation for public parts. Details: [[3D Asset Plan]] section 7.

## ADR-006 — 3D asset defaults: metres, sources in repo (LFS), licence TBD
- **Date:** 2026-12-15 · **Status:** accepted as default, open for Mico to change · **Decided by:** Claude (asked to pick sensible defaults)
- **Context:** The [[3D Asset Plan]] section 6 left units, asset licence and where `.blend` files live open; wave 0 needed answers to start.
- **Decision:** (1) 1 Blender unit = 1 m at real size, origin at the seating plane. (2) Source `.blend` files and textures in the repo under `assets-src/`, tracked with Git LFS. (3) Licence of our own models: TBD until [[Open Questions]] 2 is settled; KiCad-derived models stay CC-BY-SA 4.0 either way.
- **Consequences:** Pipeline in `tools/blender/` writes to `assets-src/` and `packages/parts/src/`. Changing (2) means moving one folder and the path in `build_family.py`. See [[3D Assets Wave 0]].

## ADR-007 — Linux boards: Python-on-Pi runtime first, full Linux VM later
- **Date:** 2026-12-15 · **Status:** accepted, amended by ADR-008 · **Decided by:** Mico ("update the plan", 2026-12-15; approach proposed by Claude)
- **Context:** Pi 4 / Pi 5 are Linux computers; the MCU emulators cannot run them, and a full ARM VM is slow, heavy and non-deterministic.
- **Decision:** Two runtimes behind one board model. Tier 1 (Phase 5): Pyodide in a worker with shims for gpiozero, RPi.GPIO, smbus2, spidev, serial, paho-mqtt, mapped to the sim bus and virtual network; web + desktop, deterministic. Tier 2 (Phase 8): QEMU aarch64 `virt` machine as a separate process (GPL out of process), Cirku Debian image with `cirku-bridge` (gpio-sim + virtio-serial for GPIO/I2C/SPI/UART, virtio-net into the virtual network), snapshots for fast start; desktop first, web later via cloud runner or qemu-wasm after a prototype.
- **Consequences:** New worker type and Python shim package in Phase 5; Phase 8 gains the VM runner and guest image. Details: [[Linux Board Simulation]].
- **Amended by ADR-008 (desktop-only):** Tier 1 runs in the desktop app only (Pyodide ships with the app); the web options for Tier 2 (cloud runner, qemu-wasm) are dropped. Tier 1 = Phase 5 steps 5.8–5.11 in [[Implementation Phases]]; Wave 5 Pi models are needed for Phase 5, not Phase 8.

## ADR-008 — Desktop-only: no web version, same stack
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico
- **Context:** Raspberry Pi 4/5 support raised the question of running full Linux, which isn't practical in a browser. The web-first plan (ADR-003) also needed a cloud compile service. Mico asked to drop the web version and keep Tauri 2 + Vue 3 + Three.js/TresJS + Supabase.
- **Decision:** Cirku ships only as a Tauri desktop app for Windows, macOS and Linux. No web build, no web hosting of the app. Arduino/Pico/ESP code compiles **locally** with `arduino-cli` (and a clang/wasi-sdk for ESP32 HAL) run as Tauri sidecars; cores install on first use. Supabase stays for accounts, cloud save/sync, sharing, custom-part uploads and the AI proxy. MCP becomes a local stdio sidecar. A read-only web viewer for shared projects stays a Phase 8 idea.
- **Consequences:** No compile queue, compile workers, `compile_jobs` / `compile_artifacts` tables or `builds` bucket ([[ERD]] to be trimmed in 4.1). Phases re-timed (compile moves into Phase 2, Pi script level into Phase 5, Phase 7 ships signed installers and an updater). New costs: code-signing certificates, installer size, a download step, and no Chromebook / locked school PC users (goes against the web-first advice in [[Market Analysis]] recommendation 4). Linux boards: ADR-007. Pages updated: [[Product Plan]], [[Tech Stack]], [[Architecture]], [[Implementation Phases]], [[Open Questions]], [[3D Asset Plan]], `AGENTS.md`, [[tauri-command]].

## ADR-009 — Bundle the AVR compiler in the installer; other cores on first use
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico (option proposed by Claude)
- **Context:** Local compile (ADR-008) needs arduino-cli and a board core. The AVR toolchain is about 100–200 MB. Downloading it on first compile makes the first Blink need internet and a wait, which hurts classrooms with poor internet.
- **Decision:** Ship `arduino-cli` as a Tauri sidecar and the `arduino:avr` core (Uno, Nano, Mega, Pro Mini) pre-installed as a bundled resource, copied to the app data folder on first launch. ESP32 and RP2040 cores download the first time those boards are used. How-to: [[bundle-arduino-toolchain]].
- **Consequences:** Larger installer (measure per OS in 7.8); first AVR compile works offline. CI prefetches the core per OS/arch. Every bundled Mach-O must be signed for macOS notarization. GPL tools stay separate processes with licence notices. Answers the bundling item in [[Open Questions]].

## ADR-010 — Open source, in a public GitHub repo
- **Date:** 2026-12-15 · **Status:** accepted (licence still open) · **Decided by:** Mico
- **Context:** [[Open Questions]] 2 asked for the business model (open source, open core or closed).
- **Decision:** Cirku is open source and developed in a public GitHub repository. The licence (code and 3D models) is chosen separately ([[Open Questions]] 2).
- **Consequences:** The repo (step 0.1) is public, with secret scanning and push protection; only the Supabase anon key may appear in code. The vault is committed with the code, so it is public too: keep personal details out of it. Windows signing can use SignPath Foundation (free for OSI-licensed projects; needs CI-built releases, a code signing policy page and MFA); macOS still needs a paid Apple Developer account. GPL tools (arduino-cli, avr-gcc, QEMU) stay separate processes, which works with any licence choice.

## ADR-011 — npm workspaces instead of pnpm
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico ("stick to npm")
- **Context:** The stack planned pnpm workspaces for the monorepo. pnpm was not installed; npm ships with Node.
- **Decision:** Use npm workspaces (`workspaces: ["apps/*", "packages/*"]` in the root `package.json`, one `package-lock.json`). Internal packages depend on each other with `"*"`. Run scripts in one package with `npm run <script> -w @cirku/<name>`.
- **Consequences:** No extra tool to install; slightly looser dependency isolation than pnpm (hoisting can hide a missing dependency, so list every import in that package's `package.json`). CI uses `npm ci`. Pages updated: `AGENTS.md`, [[Tech Stack]], [[Architecture]], [[Implementation Phases]], [[bundle-arduino-toolchain]].

## ADR-012 — UI kit: shadcn-vue (Reka UI) on Tailwind 4
- **Date:** 2026-12-15 · **Status:** accepted as default, open for Mico to change · **Decided by:** Claude (step 0.8, asked to finish Phase 0)
- **Context:** Step 0.8 asked shadcn-vue vs PrimeVue (unstyled). The app already uses Tailwind 4.
- **Decision:** shadcn-vue with Reka UI primitives. Components are copied into `packages/ui` (we own the code), styled with Tailwind, accessible by default. Set up with `npx shadcn-vue@latest init` in step 1.2, when the first panels are built.
- **Consequences:** No runtime UI library to upgrade; we maintain the copied components. PrimeVue's ready-made data table and tree would have to be built or added per component (TanStack Table if needed).

## ADR-013 — 2D wiring view: custom SVG, not Vue Flow
- **Date:** 2026-12-15 · **Status:** accepted as default, open for Mico to change · **Decided by:** Claude (step 0.8)
- **Context:** Step 2.4 needs a 2D view where wires run pin to pin on board pinouts and breadboards. Vue Flow is a node-graph editor (nodes with a few handles, auto-routed edges).
- **Decision:** A custom SVG canvas in `packages/ui`: part outlines and pin positions come from each `part.json`, wires are polylines with bend points, snapping to pins and breadboard holes, pan/zoom with a small helper. Hundreds of pins per breadboard and free-form wire routing fit poorly into Vue Flow's node/handle model.
- **Consequences:** More code in 2.4 (hit-testing, snapping, pan/zoom), full control over looks and performance. Revisit if a node-graph view is ever needed (e.g. a dataflow/dashboard editor), where Vue Flow fits well.

## ADR-014 — Code licence: GPL-3.0-only
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico ("I forgot to change it to GPL 3.0. can you update it?", then "GPL-3.0-only")
- **Context:** ADR-010 made Cirku open source; [[Open Questions]] 2 left the licence open. The repo was created with an MIT `LICENSE` by mistake.
- **Decision:** Cirku's code is licensed **GPL-3.0-only** (SPDX). `LICENSE` holds the GNU GPL v3 text from gnu.org; `license` fields in every `package.json` and `Cargo.toml` say `GPL-3.0-only`.
- **Consequences:** Forks and redistributed builds must stay GPL and publish their source. Dependencies under MIT/Apache/BSD are compatible; check new dependencies for GPL compatibility (no GPL-incompatible licences such as SSPL or proprietary SDKs linked into the app). arduino-cli/avr-gcc/QEMU (GPL) can still run as sidecars. SignPath Foundation (Windows signing) accepts GPL. The 3D model licence (ADR-006) is still open. "Only" means a future GPL v4 does not apply automatically; moving to it would need every copyright holder's consent, so contributions should be accepted under GPL-3.0-only.

## ADR-015 — Every UI is described in text and approved by Mico before code
- **Date:** 2026-12-15 · **Status:** accepted (revised the same day) · **Decided by:** Mico ("before you make a code for ui, just describe it first and let me approve it")
- **Context:** Mico first asked for Figma designs before UI code ("make 1st in figma for me to approve it"). The Figma Starter plan limits MCP tool calls, and the limit ran out after the first proposal, so Mico changed the rule to a written description. The existing Figma file "Cirku UI Proposal" and the screenshots in `06 Design/ui-proposal/` remain the reference for the overall look.
- **Decision:** No UI code (Vue components, panels, screens, dialogs, visual changes) is written until the agent has described the UI in text (layout, controls, states, behaviour) and Mico has approved it. Do not use Figma MCP calls unless Mico asks for them. Link or quote the approved description in the commit/PR.
- **Consequences:** UI steps in [[Implementation Phases]] get a "describe the UI → Mico approves" step before coding. Non-visual code (sim-core, emulators, project-api, Rust) is not affected. Small fixes that keep an approved design as-is do not need a new approval.

## ADR-016 — ReUI as a visual reference; components stay shadcn-vue
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Claude, following Mico's "use https://reui.io/components for component library if possible"
- **Context:** Mico asked to use ReUI (reui.io) if possible. ReUI is a shadcn/ui registry built for **React** 19 + Tailwind 4 (some items premium, behind a licence key). Cirku's UI is Vue 3 (ADR-002 stack), so ReUI's components cannot be installed or run in it.
- **Decision:** Keep shadcn-vue on Reka UI (ADR-012) as the component library. Use ReUI's free components as a **visual and behaviour reference**: when a ReUI component fits (for example a data grid, tree, stepper, or filter chips), rebuild it in Vue with shadcn-vue primitives and Tailwind, matching its look. Never copy premium ReUI code.
- **Consequences:** Same look Mico wanted, no React in the app. Porting takes more work per component than `npx shadcn add`. Revisit if a Vue port of ReUI appears.

## ADR-017 — Frontend folder structure: components, types, services apart
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Mico ("for components, types, and services, separate them by folder")
- **Decision:** In `apps/desktop/src` (and the same idea inside `packages/ui/src`):
  - `components/` — Vue components only, grouped by area: `components/ui/` (shadcn-vue generated), `components/layout/` (app shell, panels), `components/parts/`, `components/scene/`, `components/inspector/` and so on.
  - `types/` — shared TypeScript types and interfaces (no runtime code).
  - `services/` — logic that talks to something: Tauri/platform calls, file save/open, Supabase, the Project API wrapper. No Vue templates.
  - `stores/` (Pinia), `composables/` (`useX` hooks), `views/` (routed screens), `assets/`, `diagnostics/` stay as they are.
  - Components never call Tauri, Supabase or `invoke` directly; they go through a service or the platform layer.
- **Consequences:** Easier for several agents to work at once. The Agent Guide carries the rule.

## ADR-018 — Net solver lives in `packages/sim-core` (`src/circuit/`) with pure `@cirku/parts/types`
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (step 2.3)
- **Context:** Step 2.3 (circuit net solver) could live inside `packages/sim-core` or in a new `packages/circuit` package. [[Architecture]] already lists the net solver inside `packages/sim-core`, and `eslint.config.js` already enforces UI-free determinism (blocking Vue, DOM, Three.js, Tauri, `Math.random`, and `Date.now`) on `packages/sim-core/**/*.ts`. Meanwhile `@cirku/parts`'s default entry uses Vite's `import.meta.glob` for GLB/thumbnail assets, which would pull Vite types and asset manifests into `sim-core` if imported directly.
- **Decision:** Put the net solver in `packages/sim-core/src/circuit/netSolver.ts`. Extract pure manifest types and breadboard hole-resolution helpers (`PartManifest`, `BreadboardConnectivity`, `resolveBreadboardHoleNet`, `isValidPartPin`) into `@cirku/parts/types` (`packages/parts/src/types.ts`, zero Vite globals), and store breadboard internal strip/rail topology under a top-level `"connectivity"` field in `breadboard_170/400/830/part.json` (keeping `"properties"` clean for the inspector). `solveCircuit()` takes a `ReadonlyMap<string, PartManifest>` catalog argument rather than importing `partCatalog` directly.
- **Consequences:** `packages/sim-core` remains Vite-free, DOM-free, and strictly deterministic with no extra workspace package or circular dependencies (`emulators` → `sim-core` → `parts/types` + `project-format`). Breadboards resolve row strips and power rails directly from `part.json` without parsing GLB extras at sim time.

## ADR-019 — AVR emulator core separated from Comlink worker shell; slice-returned events
- **Date:** 2026-12-15 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (step 2.2)
- **Context:** Step 2.2 wraps `avr8js` inside a Web Worker via Comlink for the desktop app, while CI and headless determinism tests execute in Node without browser Web Workers.
- **Decision:** Separate the pure `AvrEmulator` class (`packages/emulators/src/avr/AvrEmulator.ts`) and `createAvrWorkerTarget()` RPC implementation (`src/worker/avrWorkerApi.ts`) from the 3-line worker entry point (`src/worker/avr.worker.ts`, exported as `@cirku/emulators/avr-worker` and not re-exported by `src/index.ts`). `runSlice(durationNs)` returns `SimEvent[]` directly (with an optional `setEventListener` push callback) so slice-boundary event ordering is deterministic without `postMessage` races.
- **Consequences:** Headless Node tests exercise the full AVR CPU/peripherals, Comlink RPC over Node's `MessageChannel`, and Blink+LED E2E determinism without a browser; Vite bundles `avr.worker.ts` cleanly across Windows, macOS, and Linux with zero Node built-ins in runtime code.

## ADR-020 — Trim Monaco editor to C++ and Python grammars only
- **Date:** 2026-12-16
- **Status:** Accepted (decided by Mico during Phase 2 Milestone 2)
- **Context:** Importing full `monaco-editor` bundles 80+ language grammars, LSP client, and web language services (~5.2 MB JS chunk), whereas Cirku only needs Arduino C++ (Phase 2) and Python (Phase 5 Raspberry Pi / MicroPython).
- **Decision:** Import `monaco-editor/editor.js` + only `languages/definitions/cpp/register.js`, `languages/definitions/python/register.js`, and lightweight core editing contributions (find, bracket matching, comment toggle, folding, hover, indentation, line/word ops).
- **Consequences:** Drops ~3 MB of unused Monaco JS and 80+ unused language chunks from `apps/desktop/dist` while preserving full Arduino C++ and Python syntax highlighting, red diagnostic squiggles, find/replace, folding, and bracket matching.

## ADR-021 — Pure breadboard hole geometry extracted to `@cirku/parts/breadboard`
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (step 3.0)
- **Context:** Enforcing single-occupancy on breadboard holes (including part legs snapped into holes) is needed in both `packages/project-api` (`add_wire` validation and legacy `.cirku` diagnostics) and `packages/scene` (3D snap-to-hole and wire-tool hover highlights). Previously, breadboard hole math lived only in `packages/scene/src/breadboardSnap.ts` alongside Three.js scene helpers, which `project-api` cannot import without pulling Three.js into pure project logic.
- **Decision:** Extract pure, Three.js-free breadboard hole geometry and part-leg-to-hole projection math (`getBreadboardHolePositions`, `findBreadboardLegHoleOccupancies`, etc.) into `packages/parts/src/breadboard.ts`, exported as `@cirku/parts/breadboard`. `packages/scene/src/breadboardSnap.ts` re-exports from it so scene placement and API occupancy checks share a single source of truth.
- **Consequences:** `packages/project-api` validates wire and part-leg occupancy identically in headless Node, tests, and the desktop app without importing Three.js or DOM APIs.

## ADR-022 — Part SDK v1 schema & determinism boundary (`@cirku/parts/sdk`, `@cirku/parts/behaviours`)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (steps 3.1–3.3)
- **Context:** Every part manifest (`part.json`) needs formal validation (pins, 3D model metadata, 2D symbol metadata, properties synced with `PROPERTY_META`, fidelity label, optional breadboard connectivity), and every sensor/actuator behaviour must run identically in `sim-core`, `emulators`, desktop Web Workers, and headless Node tests.
- **Decision:** Put the Zod v4 manifest schema (`PartManifestSchema`) and pure TypeScript `PartBehaviour` contract in `packages/parts/src/sdk/` (`@cirku/parts/sdk`), and concrete sensor/actuator behaviours in `packages/parts/src/behaviours/` (`@cirku/parts/behaviours`). Extend `eslint.config.js` with the same strict UI-free determinism guard used on `packages/sim-core` (banning Vue, DOM, Three.js, Tauri, `Math.random`, and `Date.now`) across both directories. Reused existing workspace `zod@^4.6.7` (MIT, GPL-3.0 compatible); documented authoring in [[add-a-part]].
- **Consequences:** All 79 existing `part.json` files are schema-validated in CI, every part behaviour is statically guaranteed UI-free and deterministic, and 3D visual bindings stay decoupled inside `@cirku/scene` consuming pure `PartVisualState` outputs.

## ADR-023 — Spatial environment nested-zone precedence and unified `WorldSimulation`
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (steps 3.4–3.5)
- **Context:** Sensors sample temperature, light, humidity, and soil moisture at their 3D world position `(x, y, z)` at virtual time `tNs`, while motion and distance sensors also need deterministic access to moving agents (walking person) and world obstacles. Overlapping spatial zones need unambiguous resolution so identical seeds always produce identical readings.
- **Decision:** Implement `EnvironmentModel` in `packages/sim-core/src/world/environment.ts` with global ambient defaults (or dynamic provider) overridden by box/sphere zones resolved in deterministic order: `priority ASC` → `volume DESC` (smaller/nested zone wins ties) → `id ASC` (ASCII tie-breaker), with optional smooth `blendRadiusM` feathering and stateless seeded per-sample noise. Combine `EnvironmentModel`, `DayNightCycle` (via `asAmbientProvider()`), `WalkingPersonAgent` (analytic cylinder/AABB raycast colliders), and static obstacles behind `WorldSimulation` implementing the Part SDK `WorldContext` interface.
- **Consequences:** Nested rooms/microclimates work predictably without floating-point or insertion-order flakiness; accelerated `dayLengthSimSeconds` enables multi-hour day/night testing in seconds of headless simulation while keeping identical seeded outputs across runs.

## ADR-024 — Cycle-accurate AVR protocol bridge (`AvrPartRuntimeBridge` + `AVRTWI`)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (steps 3.2–3.3)
- **Context:** Real Arduino libraries such as Adafruit DHT (microsecond one-wire pulses), HC-SR04 (`pulseIn`), Servo (1–2 ms PWM), WS2812 NeoPixel (~400–850 ns bit pulses), and Adafruit SSD1306 (hardware I2C via `Wire.h`) operate at sub-millisecond or cycle-accurate resolution that a coarse slice-boundary loop (~16 ms) cannot satisfy.
- **Decision:** Extend `AvrEmulator` with `avr8js`'s hardware `AVRTWI` peripheral (`registerI2cDevice`, `drainI2cTransactions`, `SDA`/`SCL` pin aliases), cycle-stamped GPIO listeners (`addPinCycleListener`), cycle-scheduled pin changes (`schedulePinChange`), and pin-to-ADC channel mapping. Coordinate `PartBehaviour` instances, `WorldSimulation`, `solveCircuit` (with live dynamic relay contacts), and `AvrEmulator` inside `AvrPartRuntimeBridge` (`packages/emulators/src/avr/partBridge.ts`), emitting typed `PartVisualState` maps consumed by `@cirku/scene` and optional Web Audio buzzer playback in `@cirku/desktop`.
- **Consequences:** Unmodified real Arduino sketches using `DHT.h` and `Adafruit_SSD1306.h` run cycle-accurately against Cirku's environment and world engine in both the desktop app and headless Node CI tests, with zero browser/DOM dependency in `@cirku/emulators` or `@cirku/sim-core`.

## ADR-025 — Vendored offline Arduino libraries bundled with `arduino-cli`
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Gemini 4 Neon (High) (Phase 3 exit gate)
- **Context:** Cirku compiles sketches completely offline via the bundled `arduino-cli` sidecar (ADR-008, ADR-009), and Phase 3 exit-gate sketches require real `DHT.h` and `Adafruit_SSD1306.h` libraries without internet access at runtime or during user compile.
- **Decision:** Vendor the 5 official Adafruit libraries (stripped of `examples/`, `tests/`, `fontconvert/`, `scripts/`) under `apps/desktop/src-tauri/resources/arduino-libraries/` with a machine-readable `VENDORED_LIBRARIES.json` manifest and `THIRD_PARTY_LICENSES.md`: `DHT_sensor_library@1.4.7` (MIT), `Adafruit_Unified_Sensor@1.2.0` (Apache-2.0), `Adafruit_SSD1306@2.5.18` (BSD-3-Clause), `Adafruit_GFX_Library@2.0.1` (BSD-2-Clause), and `Adafruit_BusIO@1.17.4` (MIT) — all GPL-3.0 compatible. Bundle the folder via `tauri.conf.json` and pass `--libraries <dir>` from `apps/desktop/src-tauri/src/commands/compile.rs`. In `packages/emulators/src/phase3ExitGate.test.ts`, compile real `.ino` sketches live via `arduino-cli` when the prefetched sidecar is present, and fall back cleanly to committed `.hex` fixtures compiled from those exact sketches in CI jobs that run `npm test` without prefetching `arduino-cli`.
- **Consequences:** Real DHT22 and SSD1306 sketches compile 100% offline in the desktop app and local dev tests, all third-party licenses are audited and bundled cleanly, and cross-OS GitHub Actions CI stays green while always executing the full AVR + world simulation tests.

## ADR-026 — Custom parts: `spec.json` DSL, `.cirkupart` zip, behaviours and sandbox (step 3.9)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5) (step 3.9)
- **Context:** [[World and Custom Parts v1]] section E and [[3D Asset Plan]] section 7 ask for a Part Builder, a geometry spec an AI can write, a shareable package, local storage, project embedding, and sandboxed behaviour scripts. The simulation calls part behaviours synchronously every 1 ms slice; the app CSP forbids `eval`.
- **Decision:**
  - **Spec DSL** lives in `packages/parts/src/spec/` (zod, mm units, families `pcb` body + `header`, `chip`, `usb`, `dc_jack`, `button`, `led`, `crystal`, `screw_terminal`, `box`, `cylinder`, `label`). `buildSpecGeometry()` is pure and deterministic; `getPartSpecJsonSchema()` exports the same parameter set as JSON Schema for AI tools and the Blender scripts. `@cirku/scene` turns it into a GLB with gltf-transform (no DOM, runs in a worker and in Node tests) with the standard node names (`pin_*`, `light_*`, `ctrl_*`). Labels are flat silkscreen plates with the text in node extras (no text texture yet); corner radius is stored but not modelled.
  - **Package** `.cirkupart` = zip (fflate, MIT) of `part.json`, `cirku-part.json` (origin ai/user, verified, model source, behaviour, dates, madeBy), `SOURCE.md`, optional `spec.json`, `behaviour.js`, `model.glb`, `thumbnail.png`. Fixed zip timestamps keep exports byte-identical. Import is size-capped (25 MB) and only accepts those flat names. Custom part ids start with `custom_`.
  - **Storage:** one `.cirkupart` per part in `$APPDATA/custom-parts/` through new `Platform` methods; the Tauri fs scope adds only `$APPDATA/custom-parts` and `/**` (+ `fs:allow-write-file`, `fs:allow-read-dir`). Projects embed every used custom part as a base64 `.cirkupart` in the optional `customParts` field (no schema version bump), written at save time; opening a project registers embedded parts for the session.
  - **Behaviour:** `based_on` reuses the library module (the base sees its own part id) and makes a custom board compile/run as the base board; templates `digital_out` / `analog_out` are pure modules in `packages/parts/src/behaviours/templates.ts`. **Script behaviours (`behaviour.js`) are only sandbox-tested in v1** — a throw-away classic Blob worker (allowed by `worker-src blob:`, no `eval`) with network/storage/worker/timer globals deleted from the global prototype chain and shadowed, a 1 s time limit, output validation and a two-run determinism check. They do not run in the live simulation yet because the sim needs a synchronous `step()`; running them would need a lockstep worker protocol (open question for Mico).
  - **Badges:** "AI-made, unverified" (origin ai) or "Custom" (origin user) until "I checked this part" is ticked.
- **Consequences:** AI-made parts need no Blender; library-based custom boards (e.g. gizDuino on Uno) work end-to-end. Script behaviours are accepted and validated but inert in the simulation until the lockstep worker exists.

## ADR-027 — Graphics quality levels and Auto (step 3.10)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5) (step 3.10)
- **Context:** [[World and Custom Parts v1]] section F asks for Settings → Graphics with Low / Medium / High / Auto (default Auto), Auto stepping down after 5 s under 30 fps with a status-bar note and Undo, and the rule that graphics never changes simulation results.
- **Decision:**
  - **Profiles live in `@cirku/scene`** (`graphics.ts`, `GRAPHICS_PROFILES`) and are passed to `CirkuViewport` as a `graphics` prop. Low = no shadows, simple lighting (flat sky colour, white sun), device pixel ratio 1, minor grid lines hidden, parts smaller than 2.5 mm radius hidden beyond 1.2 m from the camera, 30 fps cap. Medium = soft PCF shadows with a 1024 map, pixel ratio up to 2, 60 fps cap. High = 2048 shadow map, pixel ratio up to 2, no cap. The cap uses TresCanvas `fps-limit` with the cap × 1.4 (`resolveFrameLimit`), because the limiter skips whole screen frames: a plain 60 gives 48 fps on a 144 Hz screen; with the headroom the rate stays at or above the cap on 60/120/144 Hz screens. The simulation has its own loop and is not throttled by it.
  - **Rendering only:** the setting lives in the desktop `graphics` store and in `localStorage` (`cirku.graphics.v1`, per computer, not in the project file). Neither the simulation store nor `sim-core` reads it; a unit test guards that the simulation store never mentions graphics.
  - **Auto** starts at High. `AutoQualityController` (pure, time passed in) steps down one level once every fps sample has been under 30 for 5 s; any sample at or above 30 restarts the window, and each further step needs a fresh 5 s. Samples are ignored while the page is hidden. Each step shows "Switched to … graphics for speed · Undo" in the status bar for 15 s. **Undo** goes back one level and holds it for the rest of the session (no more automatic steps until the setting is changed or the app restarts); Auto never steps back up by itself.
  - **Settings dialog:** File → Settings… (Ctrl+,) opens the Settings dialog from Phase 2 ([[Wiring and Running v1]]), which now has two tabs: **Compilers** and **Graphics**. The status-bar fps readout is a button with the tooltip "Graphics: {level}" that opens the same dialog.
- **Consequences:** slow machines get a usable frame rate without user action; the simulation is identical on every level. Auto may step down while the window is visible but throttled by the OS (e.g. fully covered); the user can Undo or pick a fixed level.

## ADR-028 — Keep eval-using code out of the main bundle; check the release build
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5) (found in the step 3.10 speed check)
- **Context:** the desktop CSP is `script-src 'self' 'wasm-unsafe-eval'` (no `unsafe-eval`). `@gltf-transform/functions` depends on `ndarray-ops`, which builds functions with `Function(...)` when it loads. Once `modelImport.ts` reached the main bundle, the release app opened with a blank window, while `npm run dev` and `dev:web` looked fine. Separately, Tauri's `resource_dir()` returns `\\?\` paths in release builds, which gcc cannot use as include paths.
- **Decision:**
  - `packages/scene/src/modelImport.ts` (the conversion pipeline) is only loaded by `modelImport.worker.ts` or through a lazy `import()`. Main-thread code uses `modelImportShared.ts` (types, constants, base64 helpers) and `gltfIO.ts` (WebIO + extensions + meshopt, no `functions`). `cspSafeImports.test.ts` guards the static imports.
  - Paths handed to external tools are stripped of the `\\?\` prefix (`strip_verbatim_prefix` in `compile.rs`).
  - Steps that touch bundling, workers or Tauri resources are checked in the release build (`npm run build -- --no-bundle`), not only in dev.
- **Consequences:** the release app starts again and bundled Arduino libraries compile. Workers can still use `ndarray-ops`, because worker scripts are not blocked by the page CSP in this setup (the model-import worker ran in the release build).

## ADR-029 — Current-limited bench supply in the net solver (step 3.11)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5) (step 3.11)
- **Context:** [[Bench Power Supply v1]] needs a supply that holds its set voltage (CV) until the load reaches its current limit, then holds the current and lets the voltage drop (CC); a short gives the limit at about 0 V instead of an error. The existing net solver only knew fixed-voltage sources (batteries are a fixed pin voltage; `r_internal_ohm` is not used) and computed currents only for LEDs along their path. Part SDK behaviours drive pins digitally and cannot express a current-limited analog source.
- **Decision:**
  - A part is a **bench supply** when its manifest has numeric `v_set` and `i_limit` properties and `positive` / `negative` pins (`isBenchSupplyManifest`). Settings come from live overrides (`NetSolverInput.benchSupplies`, used while running), then part properties, then the manifest, clamped to `v_max` / `i_max` (`resolveBenchSupplySettings`). The electrical behaviour lives in `sim-core`, not in a Part SDK behaviour module, so it also works in the ERC and needs no board.
  - `solveCircuit` runs the existing solve as a **pass** with each supply's `positive` pin driven at a given voltage (a `vcc` driver marked `currentLimited`). With output off, `positive` and `negative` drive nothing; `earth` is always 0 V.
  - **Load current** at that voltage = nodal analysis of the resistor network from the + net (driven nets fixed, other nets solved with a 1 nS leak so floating chains stay finite) + the current of every LED fed from the + net. A + net tied straight to 0 V is an infinite load.
  - If the load at `v_set` is at most `i_limit` → **CV**. Otherwise **CC**: bisection (28 steps) on the output voltage for the highest voltage whose load equals the limit; the final pass uses the upper bracket so loads with a hard knee (an LED without resistor) still report as before (`led_no_resistor`). Several supplies are settled one after another in id order.
  - A current-limited driver pulled to 0 V by a ground is not a `short_vcc_gnd` error (the net reads LOW, 0 V). Fights with an MCU output (`driver_conflict`), `voltage_conflict` (e.g. 12 V into the Uno 5V pin) and `overvoltage_pin` are unchanged. The ERC static check uses the set voltage, not the manifest pin voltage (30 V = maximum).
  - `NetSolverResult.supplies` reports mode (`cv` / `cc` / `off`), voltage and current; `LedEvaluation.anodeSourceNetId` was added.
  - **UI wiring:** changes made while running are live overrides in the simulation store and are written to the project as undoable `set_part_property` edits when the simulation stops (the knobs stay where you turned them); when stopped every change is an undoable edit.
- **Consequences:** deterministic and UI-free; CC costs about 30 extra solve passes per frame per limiting supply (small circuits only so far). Boards and modules draw no modelled current yet (an Uno on the supply shows 0 A); parallel loads mixing resistor networks and LEDs on the same node are approximate.

## ADR-030 — Only supply outputs are voltage sources in the net solver
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), after Mico's test
- **Context:** Mico wired the bench supply (12 V) to an LM2596 buck converter input and Run was blocked with "Conflicting power rails (12 V and 40 V)". The solver treated every static `power` pin as a voltage source at its manifest voltage, except VIN/RAW/DC_IN/VCC_IN. So the buck IN+ (40 V = its maximum rating) and the 7805 IN (5 V default) acted as sources, and so did the VCC pins of sensors, actuators and modules.
- **Decision:** `isPowerSourcePin` in `netSolver.ts`: a `power` pin drives its net only if its part is in the `power` or `boards` category, or the pin says `direction: "output"`. Pins with `direction: "input"` (buck `IN_P`, 7805 `IN`) and the VIN/RAW/DC_IN/VCC_IN pins are loads. Power pins of all other categories are loads.
- **Consequences:** no false rail conflicts when a supply feeds a regulator or a module. A wrong-voltage supply on a module is no longer flagged by this rule; over-voltage on parts stays the job of the `overvoltage_pin` checks. The buck and 7805 outputs are still fixed-voltage sources that do not depend on their input being powered (follow-up). Test: `packages/sim-core/src/circuit/powerInputs.test.ts`.

## ADR-031 — The whole simulation runs in one Web Worker (step 4.0a)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, for Mico's 4.0a target
- **Context:** step 3.10 measured 23–35 fps on High while one Uno ran, at any graphics level: the AVR emulators (avr8js), the Part SDK bridges and the net solver ran on the main thread in the same `requestAnimationFrame` as rendering, with an 18 ms budget per frame, so both rendering and the simulation (0.13–0.51× real time) starved. The old per-board AVR worker path was only used when no interactive part was present, and it awaited one RPC per board per 1 ms slice.
- **Decision:**
  - One dedicated module worker per run (`apps/desktop/src/sim/sim.worker.ts`, Comlink) owns the whole session: `SimScheduler`, every `AvrEmulator`, the `AvrPartRuntimeBridge`s, the `WorldSimulation` and the circuit solve (`SimSessionCore`, pure and synchronous, no Vue/DOM/Tauri). It runs its own real-time loop: each tick steps whole 1 ms slices to catch up with wall time × speed for at most 8 ms, then yields (MessageChannel) so inputs get in; if the simulation is slower than real time the backlog is dropped above 20 ms (no catch-up burst).
  - The worker posts a **snapshot** at most every 16 ms and after every input: sim time, real-time ratio, LED brightness, part visuals (servo, relay, OLED, NeoPixel, buzzer), bench supply operating points, board LEDs, live pin readings, new pin badges and new serial bytes with their sim timestamps. Sections that did not change are left out. All snapshots go through one Comlink proxy callback, so they arrive in order; input calls return the snapshot's `seq` and `SimEngine` resolves only after that snapshot was applied, so `await store.setButtonPressed(...)` still shows the result right away.
  - The main thread renders and sends input: Run/Pause/Step/Stop, speed, buttons, pots, bench supply knobs, serial TX and live environment/person/room edits (`syncWorld`). It keeps a display-only copy of the world for the walking-person positions, sensor tiles and sparklines (pure functions of the project and sim time).
  - **Determinism:** the circuit is solved every 4 simulated slices (and right after an input), not per rendered frame, so a run gives the same output however the worker's ticks fall; inputs apply at the next slice boundary. Tests: `apps/desktop/src/sim/simSessionCore.test.ts` (real DHT22 + PIR firmware: same seed → identical bytes and timestamps; same output with randomly chunked fake-clock ticks; the protocol over a Comlink `MessageChannel`). The store tests run the same worker code in-process (`createSimEngine` falls back when `Worker` is missing).
  - Speed-ups that keep results identical: the bridge skips `solveCircuit` when its inputs (pin modes, part drives, dynamic contacts) are unchanged since the last slice (it re-solved the full project once or twice per 1 ms slice); the scheduler's event log is off for live runs (it grew without bound).
- **Consequences:** rendering no longer waits for the simulation, and the simulation gets a whole core. All boards still share one worker (one core); a worker per board in lockstep is a later option if multi-board projects get slow. Visuals lag the simulation by at most one snapshot (≤16 ms). Script behaviours of custom parts (ADR-026) can later run inside this worker. Measured results: [[Perf Check 50 Parts#Step 4.0a: simulation in a Web Worker]] (High 28–32 → 70–92 fps while running; sim 0.17–0.20× → 0.31–0.37×).

## ADR-032 — Regulator outputs follow their input (step 4.0b)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, follow-up of ADR-030 asked by Mico
- **Context:** after ADR-030 the buck LM2596 `OUT_P` and the 7805 `OUT` were still fixed 5 V sources: an LED on an unpowered buck lit.
- **Decision:** a **regulator** is a `power` part with a power pin marked `direction: "input"` and a power output pin (`isRegulatorManifest`). `solveCircuit` starts with every regulator output off, solves, reads each regulator's IN net voltage and turns outputs on, repeating until nothing changes (one round per stage of a chain, capped). Output for input voltage `Vin`, set voltage `Vout` (pin voltage, else `vout` property) and `dropout_v` (placed part, then manifest, default 2 V; buck 1.5 V, 7805 2 V):
  - IN unpowered or floating → output **not driven** (`off`);
  - `Vin − Vout ≥ dropout` → `Vout` (`regulating`);
  - otherwise → `Vin − dropout` while that is above 0.05 V (`dropout`), else off.
  Following `Vin − dropout` was chosen over switching off because that is what a real 7805 or a buck at 100 % duty does when the input sags (a 7805 on 6 V gives about 4 V), so a weak supply shows up as a dim LED / low reading instead of a dead circuit. The state is in `NetSolverResult.regulators`.
- **Consequences:** bench supply → buck → LED works; unpowered buck → LED off; turning the bench supply output off turns the buck off. Regulator inputs still draw no modelled current, so the bench supply does not see the regulator's load (same open question as boards drawing current). The MB102 is not a regulator under this rule (its DC_IN is not marked as an input; its barrel jack is not modelled) and keeps supplying 5 V. Tests: `packages/sim-core/src/circuit/regulators.test.ts`.

## ADR-033 — Cloud schema as built (steps 4.1–4.9)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, building [[Accounts and Cloud v1]] (approved by Mico)
- **Context:** the [[ERD]] base schema (seven tables) was a first cut. Sync, conflicts, Remix, revoking links and limits needed a few more columns and one more table.
- **Decision:** migrations `supabase/migrations/20261216120000_cloud_base.sql` … `20261216180000_versions_via_function.sql`. Additions to the first cut: timestamps on every table; `projects.local_id` (unique per owner, the id inside the `.cirku` file), `thumbnail_path`, `remixed_from_id`, `size_bytes`; `project_versions.device_name`, `size_bytes`, `created_by default auth.uid()`; `assets.project_id`, `size_bytes`, asset kind `part`; `share_links.created_by`, `created_at`, `revoked_at` (one link per project); `custom_parts.part_id`, `verified`, `size_bytes`, `updated_at`; new table `part_upload_events` (counts uploads for the daily limit). Clients never write versions or share links directly: security definer functions `save_project_version`, `create_share_link`, `get_share_info`, `get_share_document`, `get_shared_part`, `storage_used`, `storage_has_room` do it and check ownership and limits. Profiles: clients may update only `display_name` and `avatar_url` (column grants). Storage paths are `<bucket>/<uid>/…`; table and storage policies check the uid segment. Types are generated into `packages/supabase-client/src/database.types.ts` (`npm run supabase:types`).
- **Consequences:** [[ERD]] and `cirku.dbml` now show the schema as built. RLS tests: `npm run test:rls` (23 tests, local stack only). Nothing is pushed to the linked cloud project; Mico pushes the migrations when he chooses.

## ADR-034 — Cloud sync: local file first, versions with a base, conflict prompt
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, from [[Accounts and Cloud v1]] section B
- **Decision:** the `.cirku` file stays the source of truth. After every save of a project marked "keep in cloud" the app calls `save_project_version(local_id, title, document, device_name, base_version_id, force)`. If the cloud's current version is not the base this PC last saw, the function returns `conflict` with the other device's name and time, and the app asks **Keep mine** (force), **Use the cloud one** (replace the local file) or **Keep both** (save mine as a copy). Bookkeeping (`keepInCloud`, `projectId`, `baseVersionId`, `remixedFromSlug`) lives per user in app data `cloud-sync.json`, keyed `userId:localId`. Offline saves retry later. Only the last 30 versions are kept. Open from cloud downloads into Documents/Cirku and lists only the user's own projects (`owner_id = me`; RLS also lets everyone read public projects).
- **Consequences:** works signed out (nothing happens); no background sync of unsaved edits; no merge, one version wins or both are kept.

## ADR-035 — Cloud documents store binaries as content-addressed asset refs
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker
- **Decision:** before a version is saved, embedded binaries (imported models) are uploaded once to `models/<uid>/<sha256>.<ext>` and replaced in the JSON by `cirku-asset:models/<uid>/<sha256>.<ext>`; downloading inlines them again. Thumbnails go to the public `thumbnails/<uid>/<project id>.png` after each sync. Shared documents get 1-hour signed URLs for their refs.
- **Consequences:** versions stay small (10 MB document cap without models) and the same model is stored once however many versions use it. Unused model files are not garbage-collected yet.

## ADR-036 — Desktop session in the OS keychain; deep links through one instance
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, from plan step 4.2
- **Decision:** supabase-js runs with PKCE; its auth storage is the OS keychain (`keyring` crate, service `io.github.m1cko25.cirku`), split into 1000-character chunks because Windows Credential Manager caps a secret at 2560 bytes. If the keychain fails the session lives in memory only (sign in again next start). Sign-in opens the system browser; Supabase redirects to `cirku://auth-callback?code=…`. `tauri-plugin-single-instance` (with `deep-link`) is registered first, so a link opened while Cirku runs goes to the running window; links that arrive before the UI is ready are queued (`take_pending_deep_links`). Shared links use `cirku://open/<slug>`.
- **Consequences:** works the same on Windows, macOS and Linux (Secret Service). `tauri dev` registers the `cirku://` scheme for the dev build (Windows/Linux `register_all`).

## ADR-037 — Share links go through the `share` Edge Function
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, from plan step 4.5
- **Decision:** `POST /functions/v1/share {projectId}` (as the user) calls `create_share_link`; there is one link per project and switching it off/on keeps the slug. `GET /functions/v1/share?slug=` is public (`verify_jwt = false`): it returns the title, owner name, thumbnail and current document, plus signed paths for the models, using the service role on the server only. The app opens it read-only with **Remix** (an unsaved local copy with a new id; its first sync records `remixed_from_id`). The landing page `apps/share-page/` (static, not deployed) shows title, owner and thumbnail with "Open in Cirku" and download buttons. Signed URLs are returned as relative `/storage/v1/...` paths because the Edge runtime sees an internal host name.
- **Consequences:** anyone with a slug can read that project until the owner switches the link off; slugs are 12 random alphanumerics. `VITE_SHARE_BASE_URL` must point at wherever the share page is hosted.

## ADR-038 — Cloud limits live in one SQL function and come back as messages
- **Date:** 2026-12-16 · **Status:** accepted (numbers are placeholders for Mico to confirm) · **Decided by:** Claude (Opus 5.5), Orca worker, from plan step 4.7
- **Decision:** `public.cirku_limits()` holds them: storage 500 MB per user, model 50 MB, thumbnail 1 MB, part 20 MB, document 10 MB, 30 versions kept, 20 share links / 24 h, 30 part uploads / 24 h. Database functions raise `limit:<name>:<message>`; the app turns them into a `CloudLimitError` and shows the plain message as a toast or inline error (for example "This project is too big to sync (max 10 MB without its models)."). The app checks sizes before uploading; bucket size limits and `storage_has_room()` in the upload policies enforce them again on the server. Versions can only be written by `save_project_version()` (security definer, migration `20261216180000`): a direct insert would skip the size, storage and pruning checks.
- **Consequences:** changing a limit is one migration (plus `CLOUD_LIMITS` in `apps/desktop/src/services/cloud/cloudLimits.ts`, which mirrors them for early checks). Per-plan limits wait for pricing ([[Open Questions]]).

## ADR-039 — Deleted files leave Storage through a queue and the `storage-cleanup` Edge Function
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, task approved by Mico ("yup")
- **Context:** deleting a project, version, imported model or custom part left its files in Storage, still counting against the user's 500 MB (ADR-035 left model files uncollected). Files cannot be deleted with SQL (`storage.protect_delete` trigger); they must go through the Storage API. Models are content-addressed and shared by many versions and projects, so a file may only go when nothing of its owner refers to it.
- **Decision:** migration `20261216190000_storage_cleanup.sql`:
  - **Queue:** delete triggers on `project_versions` (its model refs), `projects` (thumbnail), `assets` and `custom_parts` (delete, or a changed `storage_path`) add candidate paths to `storage_cleanup_queue`. Clients have no access to the table.
  - **Worker:** Edge Function `storage-cleanup` (`verify_jwt = false`, checks the caller itself). A signed-in user's call cleans only their own folder; a call with the service-role/secret key cleans everyone (for an optional schedule); no token → 401. It queues orphans (files in the owner's folders that nothing refers to and that are older than **1 day**, which catches files of failed or interrupted saves), then **claims** rows: each is re-checked under a per-owner advisory lock and dropped if it is still referenced. Claimed files are removed through the Storage API; `storage_cleanup_finish` deletes the queue rows and the `assets` marker of removed files and puts failures back to pending with an attempt count.
  - **Never removing a file in use:** references are owner-scoped (my versions' `cirku-asset:models/<name>`, my projects' thumbnails, my custom parts). `save_project_version` (now security definer) takes the same owner lock, accepts only refs in the caller's own models folder (42501), and refuses refs to missing or claimed files with `asset_missing:<name>`; it drops pending queue rows for files it uses again. The app then re-uploads that save's models once (`forceUpload`) and retries. A `custom_parts` write to a claimed path raises 55006 ("try again"). `storage_cleanup_finish` keeps the `assets` row if the file was uploaded again meanwhile.
  - **Storage used:** `storage_used()` leaves out queued files, so Settings → Account drops right after a delete, before the files are gone.
  - **When it runs:** the app calls the function right after deleting a cloud project or part, and otherwise at most every 10 minutes (after a sync, on sign-in, on project change). A pg_cron/external schedule with the service key is optional.
  - **Share fix:** the `share` function now signs only refs in the share owner's own folder (new service-only `share_owner(slug)`); before, any `models/` path written in a shared document was signed.
- **Alternatives rejected:** deleting files from the client right after the row delete (races with other devices' saves, misses cascades and version pruning, and the client cannot tell whether another project uses a model); a pg_cron job alone (cannot reach the Storage API without `pg_net` plus a stored service key, and the delete-protection trigger blocks SQL deletes).
- **Consequences:** files linger until someone calls the function, but they stop counting at once. Queue rows left by account deletion (no FK, `delete-account` already removes the folders) wait for a service-key run; harmless. Re-uploading an edited custom part is a separate task. Tests: `supabase/tests/storage-cleanup.test.mjs` (8 tests, including that another user cannot make the cleanup remove my files).

## ADR-040 — Generated table-decoded avr8js loop; skip unchanged bridge and solve work (4.0a follow-up)
- **Date:** 2026-12-16 · **Status:** accepted · **Decided by:** Claude (Opus 5.5), Orca worker, after Mico chose "optimise first, WASM plan if it falls short"
- **Context:** after ADR-031 the sim ran at 0.31–0.55× real time on the 50-part world project (target ≥ 0.9×). Profiling showed three boards (Uno + the default Blink on a Mega and a Nano), a Mega that was boot-looping (data space too small for the ATmega2560's 0x200 bytes of I/O), an integer division per instruction in avr8js's pc wrap, and per-slice work in the part bridge and session core that repeated unchanged results.
- **Decision:**
  - The AVR loop runs `packages/emulators/src/avr/fastInstruction.generated.ts`, generated by `tools/avr/gen-fast-instruction.mjs` from the installed avr8js (`dist/esm/cpu/instruction.js`): instruction bodies copied unchanged (MIT notice kept), decoded by a 64 Ki opcode → branch table (same priority as avr8js's if-chain) and a dense `switch`; the pc wrap divides only when pc + 1 leaves program memory. `cpu.tick()` runs only when a clock event is due or an interrupt is pending with I set. avr8js stays the dependency for CPU state, peripherals and interrupts; no fork, no patch-package. The stock loop stays available (`new AvrEmulator({ core: 'avr8js' })`) as the reference.
  - **Updating avr8js:** run `node tools/avr/gen-fast-instruction.mjs` and the emulator tests. A test fails if the generated file is not up to date with the installed avr8js; the generator refuses if avr8js's instruction file changes shape.
  - `SimSessionCore` keeps the last solve and pin readings while no pin/PWM/user input changed (`reuseSolve: false` = old behaviour). The part bridge re-reads board pins only when `AvrEmulator.pinStateVersion` moved, caches the board-pin part of its solve key, and reuses each part's pin states per solve result.
  - Optimisations must give identical outputs: equivalence tests for all 65,536 opcodes, firmware runs vs the stock loop, old vs new session path, and golden whole-snapshot digests taken from the pre-optimisation code.
- **Consequences:** world project 0.55× → 1.00× real time in the release app (Node benchmark 2.32× vs `origin/main`), High still ≥ 60 fps while running; Mega sketches work. No WASM core for now; the next lever, if needed, is lazy avr8js timers (one clock event per prescaler tick today). Benchmark: `node tools/perf/sim-bench.mjs --project apps/desktop/perf/world-fifty-parts.cirku [--baseline <checkout> | --ab]`. Results: [[Perf Check 50 Parts#Step 4.0a follow-up: sim speed, avr8js optimised (2026-12-16)]].
