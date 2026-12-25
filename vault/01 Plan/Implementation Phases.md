---
tags: [plan, phases, roadmap]
updated: 2026-12-16
current_phase: 3
---
# Implementation Phases

Stack: Tauri 2 + Vue 3 + Three.js (TresJS) + Supabase, **desktop-only** (Windows, macOS, Linux).
See [[Tech Stack]], [[Architecture]] and [[Decisions]] ADR-008 / ADR-007.

**How to use this page (agents):** work top to bottom. Pick the first unchecked step in the current
phase, do it, tick it (`- [x]`), and record it in [[Project State]] and [[Handoff Log]]. Do not start a
phase until the previous phase's **exit gate** passes. Each step is sized to fit one agent session.

**Timing** assumes one full-time developer working with AI agents. With 2–3 people, phases 3–6 can run
in parallel and the MVP lands roughly 40% sooner. Team size is still an [[Open Questions|open question]].

| Phase | Goal | Est. |
|---|---|---|
| 0 | Groundwork: repo, monorepo, Tauri + Vue app, Supabase project, CI with installers, webview check | 1–2 wks |
| 1 | Editor skeleton: 3D scene, project format, place devices, save/open `.cirku` files | 3–4 wks |
| 2 | First board runs: sim-core + Uno blinking an LED, wiring, serial, **local compile** | 5–6 wks |
| 3 | Parts and world: sensor/actuator library, environment fields, model import, custom parts | 4–5 wks |
| 4 | Supabase backend: accounts, cloud save and sync, storage, share links | 2–3 wks |
| 5 | Networked IoT: Pico, ESP32 HAL, WiFi model, MQTT broker, dashboards, **Raspberry Pi script level** | 7–8 wks |
| 6 | AI: Project API, built-in assistant, local MCP server | 4 wks |
| 7 | MVP polish and desktop launch: templates, performance, tests, signed installers, updater | 3–4 wks |
| 8 | Post-MVP: **real-internet IoT bridge first**, then full Linux on Pi in QEMU, QEMU ESP32, USB serial, BLE/LoRa, web viewer, community | ongoing |

Compared with the web-first plan (before 2026-12-15): the cloud compile service is gone, compiling moves
into Phase 2, Pi script level joins Phase 5, and Phase 7 ships installers instead of a website. The MVP
total stays about the same (29–36 weeks for one developer).

---

## Phase 0 — Groundwork
- [ ] 0.1 Create **public** GitHub repo `cirku` (ADR-010), `main` protected, secret scanning + push protection on, `LICENSE` from the [[Open Questions]] 2 choice, short `README.md`, add `.gitignore` (node, rust/target, `.env*`, `vault/.obsidian/workspace*.json`, `apps/desktop/src-tauri/binaries/`); Git LFS for `assets-src/`.
  - partial: repo exists (SHA-256 object format, GPL-3.0 `LICENSE`, ADR-014), `.gitignore`, `.gitattributes` + LFS and `README.md` on branch `phase-0/groundwork`. Left: `main` branch protection, secret scanning + push protection (GitHub settings, Mico).
- [x] 0.2 Init npm workspace (ADR-011): root `package.json` `workspaces` with `apps/*`, `packages/*`; root `package.json` scripts (`dev` = `tauri dev`, `build`, `lint`, `test`, `typecheck`).
- [x] 0.3 Scaffold `apps/desktop`: Vite + Vue 3 + TS + Vue Router + Pinia + Tailwind; ESLint + Prettier + `vue-tsc`.
  - partial: Vite + Vue 3 + TS + Vue Router + Pinia + Tailwind 4 + ESLint (flat) + Prettier + `vue-tsc` done. shadcn-vue (ADR-012) gets initialised in 1.2.
- [x] 0.4 Add Tauri 2 in `apps/desktop/src-tauri`; `devUrl` → Vite dev server, `frontendDist` → `../dist`. Confirm `npm run dev` (= `tauri dev`) opens the Vue app on Windows. Add the `platform` layer in `packages/ui` (desktop + mock for tests).
  - done 2026-12-15: `npm run dev` opens the Cirku window on Windows 11 (WebView2) with the TresJS test scene; platform reads `desktop` and v0.1.0 from Tauri. Screenshot: `06 Design/assets/phase-0-desktop-window.png`.
- [x] 0.5 Create empty packages with `package.json` + `tsconfig` + one test each: `ui`, `scene`, `sim-core`, `emulators`, `parts`, `project-format`, `project-api`, `supabase-client`.
- [ ] 0.6 Create Supabase project (dev) and init `supabase/` with the CLI; `supabase start` works locally; `.env.example` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
  - partial: cloud project linked by Mico (`npx supabase link`); `.env` in the repo root (Vite `envDir`), publishable key checked against the Auth API (200). Left: `supabase start` locally needs Docker Desktop (optional).
- [ ] 0.7 GitHub Actions: lint + typecheck + Vitest on PRs; `tauri build` on windows-latest, macos-latest, ubuntu-latest, uploading unsigned installers as artifacts.
  - partial: `.github/workflows/ci.yml` written (check job + 3-OS `tauri build` matrix uploading bundles). Left: green run on the PR.
- [x] 0.8 Pick UI kit (shadcn-vue vs PrimeVue unstyled) and 2D wiring approach spike (Vue Flow vs custom SVG) — record both in [[Decisions]].
  - done 2026-12-15: shadcn-vue (ADR-012) and custom SVG wiring (ADR-013), both open for Mico to change. The wiring spike itself happens at the start of 2.4.
- [ ] 0.9 Webview check: a TresJS test scene + a Web Worker + a WASM module (Rapier) run in WebView2, WKWebView and WebKitGTK; note gaps in [[Decisions]].
  - partial: `apps/desktop/src/diagnostics/webviewCheck.ts` shows a "Webview check" panel (WebGL 2, Web Worker importing sim-core, Rapier WASM, SharedArrayBuffer). Windows 11 / WebView2: WebGL 2, worker and WASM pass; SharedArrayBuffer not available (no cross-origin isolation; only needed later if emulators share memory). Screenshot: `06 Design/assets/phase-0-webview-check-windows.png`. Left: run the CI installers on a Mac and a Linux PC and read the panel.

**Exit gate:** `npm run dev` shows the Vue page; CI builds installers on 3 OSes; 0.9 scene runs on all three.

## Phase 1 — Editor skeleton
- [x] 1.1 `project-format`: zod schema v1 (devices, parts, wires, scene, environment stub, files), `createEmptyProject()`, JSON round-trip tests.
  - done 2026-12-15: `packages/project-format` (schema.ts, create.ts, migrations.ts, io.ts); `parseProject` never throws, newer files refused.
- [x] 1.2 App shell layout: top bar, left part palette, center viewport, right inspector, bottom panel (serial/log/terminal) — resizable panes.
  - done 2026-12-15: built per approved [[Editor Shell v1]] on branch `phase-1/editor-shell` (ADR-012 shadcn-vue, ADR-016 ReUI reference, ADR-017 components/types/services split). Top bar with inline rename + disabled Phase 2 run controls + undo/redo, Parts/Scene rail & searchable/filterable 2-col parts catalog, collapsible bottom panel, Inspector (project summary + part name/position in cm via `move_part`/`rename_part`), status bar with Diagnostics dialog, persisted resizable panels. Screenshot: `06 Design/assets/phase-1-editor-shell.png`.
- [x] 1.3 `scene`: TresJS canvas with orbit camera, grid floor, lights, camera presets (orbit, top-down).
  - done 2026-12-15: `packages/scene` `CirkuViewport.vue` + `SceneRig.vue` + fading 1 cm/10 cm shader grid floor, ambient/hemisphere/directional light with shadows, OrbitControls (left-drag orbit, right-drag pan, scroll zoom, `F` focus, `H` home), 300 ms animated Perspective/Top/Front presets + fullscreen (`Esc`), camera saved in `scene.camera`, synchronous `ResizeObserver` canvas sizing.
- [x] 1.4 Load board/part 3D models (GLB) from `parts`; drag from palette into the scene; select, move, rotate (transform gizmo); snap to grid and surfaces (Rapier raycast).
  - done 2026-12-15: built per approved [[Part Placement v1]] on branch `phase-1/place-parts`. Exported GLB URLs in `@cirku/parts`; added cached `GLTFLoader` (`modelCache.ts`), stand-in/error boxes, orange/grey selection & hover outlines, landing footprint, surface/grid snapping (`placementMath.ts`), and 3-arrow Move + Rotate `TransformControls` + surface-slide dragging in `@cirku/scene`. Wired pointer drag-to-place (with cursor tooltip, `R` rotate 90°, `Shift` free snap, `Esc` cancel), double-click center drop, `PlacingInspector` (pins + shortcuts), live cm inspector updates, one-undo-step `move_part`, `V`/`G`/`R`/`F`/`Delete`/`Esc` shortcuts, Problems tab error reporting, and readable Raspberry Pi card names in `@cirku/desktop`. Measured 144 fps with 21 placed parts. Screenshot: `06 Design/assets/phase-1-part-placement.png`.
- [x] 1.5 Pinia `projectStore` backed by the project document; undo/redo via command pattern (this becomes the Project API later).
  - done 2026-12-15: `packages/project-api` (defineCommand + zod input, registry, 10 commands with inverses, 200-step history) and the Pinia store in `apps/desktop/src/stores/project.ts`.
- [ ] 1.6 Local save/open: `.cirku` files through Tauri dialog + fs plugin; autosave and crash recovery in the app data folder; recent files; file association and double-click to open.
  - partial (2026-12-15): implemented per approved [[Save and Open v1]] on branch `phase-1/save-open`. Added Tauri dialog/fs/opener/single-instance plugins, `.cirku` `fileAssociations`, narrow `capabilities/default.json` (`$APPDATA/recent-files.json`, `$APPDATA/recovery/**`, `$DOCUMENT/Cirku/**`), Rust startup/single-instance/macOS `RunEvent::Opened` file-open forwarding & recent-file scope checks, `Platform` desktop + mock methods (`@cirku/ui`), `projectFileService` + `useProjectFilesStore` + `useProjectFileSession`, `FileMenu` (New/Open/Open recent cap 10 with missing-file removal/Save/Save as/Show in folder/Quit + OS shortcuts), TopBar file name & status (`Saved` / `Unsaved changes` orange dot / `Saving…` / red clickable `Couldn't save`), window title (`• <name> — Cirku`), unsaved-changes/error/missing-recent/crash-recovery dialogs, and 30 s recovery autosave. Verified native Windows `cirku.exe` title update + single-instance CLI `.cirku` open + recent-files persistence; screenshot: `06 Design/assets/phase-1-save-open.png`. Left: test OS Explorer/Finder double-click `.cirku` file association from the built CI installers on Windows, macOS (`RunEvent::Opened`), and Linux (did not run a system-wide installer locally).
- [x] 1.7 Inspector edits part properties (name, color, pin labels) from the part definition.
  - done 2026-12-15: built per approved [[Part Inspector v1]] on branch `phase-1/inspector-edit`. Added typed property metadata table (`packages/parts/src/propertyMeta.ts`), undoable `duplicate_part` command (`packages/project-api`), dynamic LED lens tinting (`M_LED_Lens` on `lens` mesh) + `pin_<id>` 3D pin-hover marker + yaw degree helpers (`packages/scene`), SI unit/prefix parser & formatter (`apps/desktop/src/services/propertyUnits.ts`), shadcn-vue `Switch` and `Select` primitives, editable header with duplicate-name amber warning, Position + Rotation (degrees), Properties (numbers with prefix parsing & invalid red state, choices, switches, 6 LED color swatches, modified dot + hover Reset to default, grey read-only facts), Pins (type dots, custom labels, 3D hover highlight), and bottom Duplicate (`Ctrl+D`, +2 cm offset, `"LED 2"`) & Delete actions. Verified `npm run lint`, `npm run typecheck`, `npm test` (26 files, 114 tests), `npm run format:check`, `npm run build:web`, `npm run dev:web` (138 fps, zero console errors), and native Windows `npm run dev`. Screenshot: `06 Design/assets/phase-1-part-inspector.png`.
- [ ] 1.8 Perf check: 50 placed parts stay above 60 fps on a mid-range laptop in WebView2 (Windows) and WKWebView (macOS); note WebKitGTK result.
  - partial: Windows WebView2 passes, 144 fps (screen limit) with 50 parts in the release app on an i5-12450H / Intel UHD laptop. macOS and Linux not run yet. See [[Perf Check 50 Parts]]; repeat with `tools/perf/make-perf-project.mjs`.

**Exit gate:** place an Uno, LED and button in 3D, save, reopen, undo/redo works, on Windows and macOS.

## Phase 2 — First board runs (the "blink" milestone)
- [x] 2.1 `sim-core`: virtual clock, scheduler with time slices, typed event bus, seeded RNG; headless tests in Node.
  - done 2026-12-15: `packages/sim-core` (`VirtualClock`, `createRng` + `deriveSeed`, `SimEventBus` covering `pin:change` / `uart:tx` / `uart:rx` / `adc:read` / `pwm:change`, `SimScheduler` with deterministic `(priority, ASCII id)` device & after-slice hook ordering, sync & async stepping, `scheduleAt`, and deterministic reset). Verified headless determinism in `scheduler.test.ts` and `index.test.ts`.
- [x] 2.2 `emulators`: avr8js wrapper in a Web Worker (Comlink) — load .hex, run slices, expose GPIO/UART/ADC/PWM events.
  - done 2026-12-15: `packages/emulators` (`avr8js@0.21.1` MIT + `comlink@4.4.2` Apache-2.0, both GPL-3.0 compatible; ADR-019). Strict IHEX8/32 parser (`intelHex.ts`), `AvrEmulator` supporting **ATmega328P** (Uno/Nano/Pro Mini: Ports B/C/D, Timers 0–2 PWM, USART0 TX/RX, 8-ch ADC) and **ATmega2560** (Mega 2560: Ports A–L, Timers 0–2 PWM, USART0 TX/RX, 16-ch ADC; Mega Timers 3–5 & USART1–3 left for later if needed), Comlink worker (`avr.worker.ts`, `avrWorkerApi.ts`, `avrWorkerClient.ts`), `SimScheduler` adapters (`avrSimDevice.ts`), and original hand-assembled prebuilt Intel HEX fixtures (`blink-atmega328p.hex` ~1 Hz PB5/D13, `serial-hello-atmega328p.hex` `"hello\n"` @ 9600 baud).
- [x] 2.3 Net solver: wires → nets; digital levels, pull-ups, simple LED current; pin-conflict detection.
  - done 2026-12-15: `packages/sim-core/src/circuit/netSolver.ts` (ADR-018) + pure `@cirku/parts/types` + breadboard `"connectivity"` metadata added to `breadboard_170/400/830/part.json`. Resolves wires, breadboard row strips & power rails, and `internal_pairs` into deterministic nets; computes digital levels (`high`, `low`, `pullup_high`, `floating`, `conflict`); evaluates Ohm's-law LED current & lit/overcurrent state through series resistors; emits typed diagnostics (`short_vcc_gnd`, `driver_conflict`, `voltage_conflict`, `led_no_resistor`, `led_overcurrent`, `invalid_pin`). Headless Blink+LED end-to-end integration test (`packages/emulators/src/integration.test.ts`) proves Uno Blink HEX + scheduler + breadboard + 220 Ω resistor + LED toggles at ~1 Hz with identical event logs across repeated runs.
- [x] 2.4 2D wiring view (from the 0.8 choice): board pinouts, drag wires pin→pin; wires mirrored as cables in 3D.
  - done 2026-12-16: implemented [[Wiring and Running v1]] on `phase-2/screens` (`06 Design/assets/phase-2-wiring.png`). Through-hole breadboard pin snapping (`packages/scene/src/breadboardSnap.ts`), 3D Wire tool (`W`) with pin/hole hover tooltips, click-to-click bend waypoints, auto colours, 3D jumper cables (`wireGeometry.ts`), Wire Inspector & Nets list, and custom SVG 2D Breadboard view + `3D · Breadboard · Split` switch (ADR-013) synced with 3D selection/wiring/live state. All wire mutations go through `@cirku/project-api` (`add_wire`, `remove_wire`, `update_wire`).
- [x] 2.5 Parts with behaviour: LED (brightness from PWM), push button, potentiometer (ADC).
  - done 2026-12-16: LED dynamic 3D & 2D glow from net solver / PWM duty (`partVisuals.ts`), live 3D & 2D push button click/hold (`ctrl_cap`, `pressedButtons` closing tactile pairs `1-2`/`3-4`), potentiometer knob drag & Inspector slider (`ctrl_knob`/`ctrl_screw`, `potRatios` -> `analogNetVoltages` -> AVR ADC), Part Inspector green `Live` badge + live pin levels (`HIGH`/`LOW`/`PWM`/`ADC`/`FLOAT`), and floating pin change badges (`D13 HIGH`).
- [x] 2.6 Run controls: start, pause, step, speed; sim time shown in the top bar.
  - done 2026-12-16: Top bar **Run** -> green `● Running` pill, **Pause**, **Stop**, **Step** (1 ms slice), `MM:SS.mmm` sim clock, speed selector (`0.25×`–`4×`), automatic recompile when sketch changed, full edit lock while running/paused, and live status bar telemetry (`Uno 1 · running`, `Sim x.xx× real time · fps`).
- [x] 2.7 Serial monitor panel (UART TX/RX) and a simple plotter.
  - done 2026-12-16: `SerialMonitorPanel.vue` (`● Serial · <board>`, baud selector, timestamped auto-scrolling TX output, TX input + Send + line ending `none`/`\n`/`\r\n`, side-by-side with Monaco when Code tab is open) and `SerialPlotterPanel.vue` (`Plotter` tab plotting comma/space-separated numeric lines over sim time with legend, Pause, Clear).
- [x] 2.8 Monaco editor per device with Arduino C++ syntax; upload a prebuilt .hex as a fallback.
  - done 2026-12-16: `MonacoCodeEditor.vue` trimmed to C++ and Python grammars only (ADR-020, saving ~3 MB vs full Monaco), light theme, default Blink sketch per board, multi-board picker, compiler error squiggles + click-to-reveal from Problems, and `"Upload .hex…"` menu with strict Intel HEX validation.
- [x] 2.9 Electrical rule checks v1: LED without resistor, short to GND, 5 V into 3.3 V pin.
  - done 2026-12-16: `ercService.ts` evaluates live circuit edits into the Problems tab with count badge and `"Show"` action (selects/focuses failing part or wire). Blocking errors (`short_vcc_gnd`, `voltage_conflict`, `driver_conflict`, `overvoltage_pin` e.g. 5 V into 3.3 V ESP32 pin) block Run with an alert banner; warnings (`LED 1 has no resistor in series`, `led_overcurrent`) surface without blocking Run.
- [x] 2.10 **Local compile:** `arduino-cli` as a Tauri sidecar with the `arduino:avr` core **bundled** in the installer (prefetched at build time, copied to app data on first launch); Compile command maps errors to Monaco markers and feeds the .hex to the worker; build cache by source hash. Follow [[bundle-arduino-toolchain]] and [[tauri-command]].
  - done 2026-12-16 (partial: Windows `x86_64-pc-windows-msvc` sidecar + `arduino:avr@1.8.6` prefetched & verified offline locally; macOS & Linux CI runners fetch their own target triples via `.github/workflows/ci.yml` + `apps/desktop/scripts/prefetch-toolchains.mjs` — installers for macOS/Linux not locally verified on Windows).
- [x] 2.11 Toolchain manager: first-launch copy of the bundled AVR core with progress; ESP32 and RP2040 cores download on first use with size and progress; settings page lists installed cores, disk use, update and remove.
  - done 2026-12-16: First-launch AVR core copy progress card (`toolchain://progress` -> `AVR core ready · offline`), first-use ESP32 (~300 MB) / RP2040 (~220 MB) missing-core download dialog (`CoreDownloadDialog.vue`), and **Settings → Compilers** dialog (`SettingsDialog.vue`, `File → Settings…` / `Ctrl+,`) backed by Rust commands (`list_installed_cores`, `install_board_core`, `update_board_core`, `remove_board_core`) and stateful `dev:web`/test mocks.

**Exit gate:** Blink and a button-controlled LED written in Monaco compile locally offline (verified on Windows with `arduino-cli` v1.6.0 + `arduino:avr@1.8.6`) and run on a breadboard (`06 Design/assets/phase-2-running.png`); same seed produces identical timestamped serial output in headless Vitest (`apps/desktop/src/stores/simulation.test.ts` & `packages/emulators/src/integration.test.ts`); compile works offline after first core install. (Note: macOS/Linux CI installer bundling still to be verified by GitHub Actions on PR.)

## Phase 3 — Parts and world
- [x] 3.0 Fix from Mico's Phase 2 test (2026-12-16): a pin or breadboard hole accepts **only one wire end**. The wire tool refuses a pin/hole that already has a wire (red highlight + tooltip "Already connected — use another hole in this row"); a part leg in a breadboard hole also counts as occupied. Check in `add_wire` validation too, so files and the API can't create it; old projects with doubled holes open with a Problems warning.
  - done 2026-12-16: extracted pure breadboard geometry to `@cirku/parts/breadboard` (ADR-021); added `packages/project-api/src/occupancy.ts` (`getPinOccupancy`, `findOccupancyViolations`) enforced in `add_wire`; wired 3D wire-tool red highlight, `not-allowed` cursor, and `"Already connected — use another hole in this row"` tooltip in `@cirku/scene` + `apps/desktop` (`getWirePinInteractionState` exported for future 2D view); legacy `.cirku` projects with doubled pins/holes open cleanly and surface Problems warnings.
- [x] 3.1 Part SDK v1: part JSON schema (pins, 3D model, 2D symbol, properties, fidelity label) + behaviour script interface; doc it as a skill.
  - done 2026-12-16: added `@cirku/parts/sdk` (Zod `PartManifestSchema` + pure deterministic `PartBehaviour` contract) and ESLint determinism guards on `packages/parts/src/sdk/**` & `behaviours/**` (ADR-022); validated all 79 existing `part.json` manifests (0 errors, 0 unregistered `PROPERTY_META` keys); documented authoring workflow in [[add-a-part]] (indexed in [[Skills Index]]).
- [x] 3.2 Sensors: DHT22 (one-wire timing), LDR, PIR, HC-SR04, soil moisture.
  - done 2026-12-16: implemented pure deterministic Part SDK v1 sensor behaviours in `@cirku/parts/behaviours` (`dht.ts` cycle-accurate DHT22/DHT11 one-wire protocol tested against real Adafruit DHT library, `ldr.ts` CdS resistance/divider ADC voltage, `pir.ts` FOV/hold/retrigger digital output, `ultrasonic.ts` HC-SR04 343 m/s trigger-to-echo raycast timing, `soil.ts` resistive soil moisture ADC & comparator); vendored official Adafruit DHT libraries for offline `arduino-cli` compile (ADR-025).
- [x] 3.3 Actuators/displays: relay, servo, buzzer, SSD1306 OLED (I2C), NeoPixel strip.
  - done 2026-12-16: implemented pure deterministic actuator/display behaviours in `@cirku/parts/behaviours` (`relay.ts` coil switching COM/NO/NC net-solver contacts, `servo.ts` 1–2 ms / 50 Hz pulse-width angle decoding, `buzzer.ts` toggle/PWM tone detection + optional Web Audio in `apps/desktop/src/services/buzzerAudio.ts`, `oled.ts` I2C SSD1306 128×64 framebuffer tested against real Adafruit SSD1306 library, `neopixel.ts` WS2812 bit timing to RGB array); added hardware `AVRTWI` + `AvrPartRuntimeBridge` in `@cirku/emulators` (ADR-024) and live 3D visual bindings in `@cirku/scene` (`anim_horn`, `light_power`/`light_status`, `screen` `DataTexture`, `light_px0..N`) without editing `.glb`/`.blend` files; vendored Adafruit SSD1306 + GFX + BusIO libraries (ADR-025).
- [x] 3.4 Environment model in sim-core: zones with temperature, light, humidity, soil fields; sensors sample at their 3D position.
  - done 2026-12-16: added pure deterministic `EnvironmentModel` in `packages/sim-core/src/world/environment.ts` (ADR-023) with global ambient defaults, box/sphere spatial zones (`priority ASC → volume DESC → id ASC`), smooth `blendRadiusM` feathering, lux/normalized helpers, and stateless seeded noise.
- [x] 3.5 Agents and time: walking-person agent on a path (trips PIR, blocks ultrasonic), day/night cycle driving light and temperature.
  - done 2026-12-16: engine (`WalkingPersonAgent`, `DayNightCycle`, `WorldSimulation`) + approved [[World and Custom Parts v1]] UI (People list, + Add person, simple grey 3D figure, interactive Draw path on floor with drag/right-click-delete dots, Slow walk/Walk/Run speed, Loop/back-and-forth, pause & visibility eye, 24 h time slider with sun/moon icon, Day length presets, Day/night switch driving 3D lighting) wired via undoable Project API commands and persisted in `.cirku`.
- [x] 3.6 Environment panel: edit zone values live, sliders and graphs.
  - done 2026-12-16: added **WORLD** sun icon in left rail, `WorldPanel.vue` with Zones list (+ Add zone, 3D translucent resizable box with 6 orange handles), live-editable Temperature °C / Humidity % / Light lux / Soil moisture % sliders + number fields + 60-second SVG sparklines synced live into `WorldSimulation` while running, and sensor live reading tiles + `"Environment here"` block in `PartInspector.vue`.
- [x] 3.7 Model import pipeline in a worker: GLB/glTF, OBJ, STL from disk → GLB; units prompt for STL; center; meshopt compression; triangle budget warning.
  - done 2026-12-16: implemented pure conversion pipeline + Web Worker (`packages/scene/src/modelImport.ts`, `modelImport.worker.ts`, `modelImportClient.ts`) using `@gltf-transform/core@4.5.1`, `@gltf-transform/extensions@4.5.1`, `@gltf-transform/functions@4.5.1`, `meshoptimizer@1.3.0` (all MIT, GPL-3.0 compatible) + `three` `OBJLoader`/`STLLoader`/`GLTFLoader` with `MeshoptDecoder`; File → Import model… + Explorer viewport drag-and-drop; `ModelImportDialog.vue` with progress bar, mm/cm/m/in units prompt & live size preview, 50k triangle budget warning, centering/floor seating, ScenePanel **Models** list (room locked by default), and `WorldSimulation` AABB collider sync for HC-SR04/PIR.
- [x] 3.8 Model setup screen: mount points, surface materials (wood/glass/concrete/metal), zones, moving parts; sidecar JSON.
  - done 2026-12-16: implemented full-window `ModelSetupScreen.vue` + `ModelSetupViewport.vue` (Surfaces: wood/glass/concrete/metal/fabric/plant, Zones aligned to model, click-to-drop Mount points, Moving parts hinge/slide with live preview slider, General scale/seating/collider role/lock) persisted via undoable `update_model`/`add_zone` commands in `.cirku` and sidecar `.cirku-model.json`.
- [x] 3.9 Custom parts: `spec.json` geometry DSL + in-app part builder (worker → GLB), `.cirkupart` package, stored in the app data folder `custom-parts/`, pin-placement for user GLBs. See [[3D Asset Plan#7. Custom components made by the user's AI]].
- [x] 3.10 Graphics quality Low/Medium/High/Auto (Mico 2026-12-16, for low-end laptops) and a speed check of the World panel: room model + walking person + day/night + 50 parts. Targets: ≥30 fps on Low with Intel UHD 620-class graphics and 8 GB RAM; ≥60 fps on High on the dev laptop. Record results next to [[Perf Check 50 Parts]]. *Done 2026-12-16: levels + Auto shipped; High passes with the sim idle (104 fps), fails while the sim runs (23–35 fps, CPU-bound main-thread sim); the UHD 620 target is still unmeasured.*
- [x] 3.11 Bench power supply part (0–30 V, 0–5 A, CV/CC current limit, live V/A displays, knobs) — Mico 2026-12-16; UI: [[Bench Power Supply v1]] (approved)

**Exit gate:** a room model is imported, a PIR and DHT22 on an Uno react to a walking person and to day/night.

## Phase 4 — Supabase backend
- [x] 4.0a Simulation speed: move the emulator and circuit solve loop off the render thread into a Web Worker (comlink), so a running sim no longer drops the World view to 23–35 fps (3.10 result, [[Perf Check 50 Parts]]). Target: High ≥60 fps while running on the dev laptop; sim speed ≥0.9× real time with Uno + PIR + DHT22. Results stay deterministic.
  - partial 2026-12-16 on `phase-4/sim-worker` (ADR-031): whole simulation in one Web Worker (`apps/desktop/src/sim/`). **fps target met** (High 70–92 fps while running, was 28–32 the same day). **Sim-speed target not met**: 0.31–0.37× (was 0.17–0.20×); avr8js itself is ~70 % of the worker time. Left: a faster AVR core (or Mico accepts the speed); open question in [[Project State]]. Results: [[Perf Check 50 Parts#Step 4.0a: simulation in a Web Worker]].
  - done 2026-12-16 on `phase-4/sim-speed` (ADR-041): **sim-speed target met**, world project 1.00× real time in the release app (0.55× before, same session), High 92–136 fps while running. Table-decoded avr8js loop, skip unchanged bridge/solve work, and a fix for the Mega 2560 boot loop. Results: [[Perf Check 50 Parts#Step 4.0a follow-up: sim speed, avr8js optimised (2026-12-16)]].
- [x] 4.0b Regulators follow their input: buck LM2596 and 7805 outputs are live only when their input is powered and above dropout (follow-up of ADR-030; Mico 2026-12-16).
  - done 2026-12-16 (ADR-032): off when IN is unpowered, set output when IN − OUT ≥ `dropout_v` (buck 1.5 V, 7805 2 V), otherwise the output follows IN − dropout. Bench supply → buck → LED lights; unpowered buck → LED off. Tests `packages/sim-core/src/circuit/regulators.test.ts`.
- UI for 4.2–4.9 is described in [[Accounts and Cloud v1]] (approved by Mico 2026-12-16; built on `phase-4/cloud`).
- [x] 4.1 Migrations: `profiles`, `projects`, `project_versions`, `assets`, `share_links`, `ai_usage` with RLS on every table; generate TS types into `supabase-client`. (No compile tables or `builds` bucket; see [[ERD]].)
  - done 2026-12-16 on `phase-4/cloud`: 8 migrations (base schema + sync, storage, share links, limits, path fix, custom parts), types in `packages/supabase-client`; schema as built in [[ERD]] (ADR-033).
- [x] 4.2 Auth UI: email magic link + GitHub + Google, PKCE in the system browser, back into the app via deep link (`cirku://auth-callback`); session kept in the OS keychain or secure store.
  - done 2026-12-16: magic link works on the local stack (Mailpit) through the real `cirku://auth-callback` deep link; GitHub/Google buttons and config are in place but need Mico's OAuth apps; session in the OS keychain (ADR-036). Screenshots `06 Design/assets/phase-4-sign-in*.png`.
- [x] 4.3 Cloud save and sync: local `.cirku` file stays the source of truth; signed-in users sync it to `projects`/`project_versions` on save; list and open cloud projects; conflict prompt; everything works signed out.
  - done 2026-12-16: keep-in-cloud prompt, sync on save, conflict prompt (Keep mine / Use the cloud one / Keep both), version history, Open from cloud, offline retry (ADR-034). Checked in the app.
- [x] 4.4 Storage: upload imported models and thumbnails to buckets with owner path prefix; signed URLs for private assets.
  - done 2026-12-16: `models` (private, content-addressed refs, ADR-035) and `thumbnails` (public) buckets, signed URLs for shared models, storage use in Settings → Account.
- [x] 4.5 Share links: `share` Edge Function creates an unlisted read-only slug; `cirku://open/<slug>` opens it read-only in the app with "Remix" (saves a local copy).
  - done 2026-12-16: `share` Edge Function, one link per project with on/off, `cirku://open/<slug>` opens read-only with Remix (ADR-037). Checked in the app signed out.
- [x] 4.6 Share landing page: the https share URL serves a small static page (Supabase Storage or any static host) with the project title and thumbnail, "Open in Cirku" (deep link) and "Download Cirku". The later read-only web viewer grows from this page.
  - done 2026-12-16: `apps/share-page/` (Vite, static, not deployed). Screenshot `phase-4-share-page.png`. Mico hosts it and sets `VITE_SHARE_BASE_URL`.
- [x] 4.7 Rate limits and size caps on uploads and share creation.
  - done 2026-12-16: `cirku_limits()` + checks in functions, bucket limits and upload policies; plain messages as toasts (ADR-038). Numbers are placeholders.
- [x] 4.8 RLS tests (one user cannot read another's private project/assets).
  - done 2026-12-16: `npm run test:rls` (vitest, local stack only): 23 tests incl. custom parts and "versions only through `save_project_version`".
- [x] 4.9 Opt-in upload of custom parts: `parts` bucket + `custom_parts` table (private / unlisted / public), RLS (extend 4.8 tests to it).
  - done 2026-12-16: `parts` bucket, visibility menu on custom part cards (Only me / Private / Unlisted / Public) with upload progress, 30 uploads / day.

**Exit gate:** sign in on two PCs, save on one and open on the other; a share link opens read-only in Cirku on a third machine, or offers the download when Cirku isn't installed.

## Phase 5 — Networked IoT and Linux boards
Started 2026-12-17 (Mico: "go phase 5"). UI for 5.3–5.11 is described in [[Network and Dashboard v1]] (approved by Mico 2026-12-17).
- [x] 5.1 Pico support: rp2040js worker, .uf2 loading, same GPIO/UART/I2C interfaces; RP2040 core in the toolchain manager.
  - done 2026-12-17 (branch `phase-5/engine`): rp2040js 1.4.4 with a clean-room boot ROM, `.uf2` from arduino-cli (arduino-pico 3.9.5 pinned, ~210 MB on first use), headless Blink. ADR-044.
- [x] 5.2 ESP32 HAL mode: Cirku HAL library (WiFi, PubSubClient-style MQTT, HTTPClient, GPIO, analogRead) compiled locally to WASM with a bundled clang (wasi-sdk) sidecar; label "behavioural".
  - partial 2026-12-17 (`phase-5/engine`): HAL (`packages/esp32-hal`), WASM guest runtime and the MQTT gate done (ADR-046).
  - done 2026-12-17 (`phase-5/screens`): Compile builds HAL sketches in the app with Zig 0.17.1 (first build ≈ 45 s, then cached).
  - changed 2026-12-17: Zig is **downloaded on first use** (~100 MB, resumable, sha256-checked, trimmed to 236 MB unpacked), not bundled; cut-off installs of Zig and board cores are detected and offered again; arduino data, builds and Zig use short paths on Windows (`%LOCALAPPDATA%\Cirku`) so the Pico compiles under long user folders (ADR-052, ADR-053).
- [x] 5.3 Network model: access points, association, IP, TCP/UDP events; latency, loss, bandwidth; RSSI from 3D distance and wall materials (Rapier line-of-sight).
  - done 2026-12-17: `NetworkModel` in sim-core (ADR-042); Wi-Fi router part (ADR-050).
- [x] 5.4 Built-in MQTT broker in a worker (topics, QoS 0/1, retained); HTTP endpoint mock.
  - done 2026-12-17: `MqttBroker`, `HttpMockServer` (ADR-043).
- [x] 5.5 Packet inspector panel (each MQTT publish / HTTP call with timing).
  - done 2026-12-17 (`phase-5/screens`): bottom tab "Network" (filter, type chips, pause, clear, details), checked in the app ([[Network and Dashboard v1]], "As built").
- [x] 5.6 Dashboard builder: gauge, line chart, switch, value tile bound to MQTT topics; saved in the project.
  - done 2026-12-17 (`phase-5/screens`): Dashboard view and Split 3D + dashboard; live in the app with the demo scene.
- [x] 5.7 Network faults: drop a link, outage events, move a node behind a wall and watch it disconnect.
  - done 2026-12-17 (`phase-5/screens`): Disconnect switch, router Outage now / at a time, walls from the world; outage and recovery checked in the app (walls headless only).
- [x] 5.8 **Pi script level runtime:** Pyodide in a worker per Pi (bundled with the app, no download); Cirku modules for `RPi.GPIO`, `gpiozero`, `smbus`/`smbus2`, `spidev`, `serial` driving sim-core pins and buses; label "behavioural". See [[Linux Board Simulation]] (Tier 1).
  - done 2026-12-17 (engine): Pyodide 314.0.8 bundled (13.4 MB), Python shims (ADR-047). Terminal UI waits for the screens.
- [x] 5.9 Pretend Pi shell: xterm.js terminal with a small shell (`ls`, `cd`, `cat`, `mkdir`, editor, `python3`, `pip` for pure-Python wheels via micropip), virtual file system per Pi saved in the project.
  - done 2026-12-17 (`phase-5/screens`): xterm.js Terminal tab, shell over the Pi's project files, `nano`, `python3`, `pip install` via the PyPI JSON API (not micropip; ADR-052). Pi Python tab with a file list.
- [x] 5.10 Pi networking: sockets, `paho-mqtt` and `requests` routed through the Cirku network model, so a Pi gateway joins MQTT scenes.
  - done 2026-12-17: sockets, paho-mqtt, requests over the network model; ESP32 ↔ Pi MQTT gate passes.
- [x] 5.11 Pi 4 and Pi 5 part definitions on the wave 5 models (40-pin header map, 3.3 V logic, ERC for 5 V on GPIO); headless test: gpiozero LED blink and button.
  - done 2026-12-17: Pi 4/5 pin maps, ERC for 5 V on GPIO; gpiozero blink + button test.
- [x] 5.12 ESP8266 code support (Mico approved 2026-12-17): `esp8266_nodemcu` and `esp01` get board specs and run sketches on the same HAL guest as the ESP32 (behavioural), with NodeMCU/ESP-01 pin maps, a 10-bit ADC on A0, `ESP8266WiFi.h` / `ESP8266HTTPClient.h`, Wi-Fi station, and an active-LOW Blink default sketch.
  - done 2026-12-17 (`phase-5/esp8266`, ADR-054): headless tests compile and run a NodeMCU blink on D1 and an ESP-01 MQTT publish (skipped without Zig).

**Exit gate:** 3–4 devices (ESP32 HAL + Pico + Uno) in a room publish sensor data over MQTT to a live dashboard; a Pi 4 running a gpiozero script reads a button, drives a relay and forwards MQTT; a 10-device scene runs at real time.
  - headless part passes 2026-12-17 (`simSessionCore.gate.test.ts`, `npm run test:perf`; ADR-051).
  - **passes in the app 2026-12-17** (`phase-5/screens`, demo `apps/desktop/perf/phase5-demo.cirku`): ESP32 HAL, Uno (serial wire through a divider) and Pico (serial to the Pi) publish to a live dashboard; the Pi button switches the relay and the dashboard switch shows it; 10-device gate 2.96× (`npm run test:perf`). The 4-board demo itself runs at 0.3–0.9× (Uno + busy ESP32 loop on one thread). The Pico firmware in that run was the prebuilt fixture; since ADR-053 (short paths) the Pico also compiles in the app on this machine (27.7 s).

## Phase 6 — AI
Started 2026-12-17 (Mico: "now next phase"). UI for 6.2–6.8 is described in [[AI Assistant and MCP v1]] (approved by Mico 2026-12-17).
From Phase 6, Joshua writes code and Andrei runs the tests and builds ([[Agent Guide#Orca bot roles (from Phase 6)]]).
- [x] 6.0 **Start item: Uno speed.** Scenes with Unos and a busy ESP32 loop run below real time (Phase 5 demo 0.3–0.9×). Make avr8js cheaper (lazy timers / idle-cycle skipping, ADR-040) and cut the per-slice host round trip for busy-polling ESP32 `loop()`s; target: the Phase 5 demo at ≥ 1×. *Done 2026-12-17 (ADR-057): headless demo 0.67–0.73× → 1.2–1.3×; ESP32 and Pi round trips cut, avr8js unchanged.*
- [x] 6.1 `project-api`: formalise every editor action as a typed command (zod input/output) from the [[Architecture#AI integration|command table]]; the UI uses it too. (Engine only, ADR-056; branch `phase-6/project-api`.)
- [x] 6.2 **AI settings, bring your own key** (ADR-055, no `ai-proxy`): Anthropic key in the OS keychain, model list, Test key; the app calls the provider directly with streaming. No metering or plan limits (Cirku pays nothing). *Done 2026-12-17, ADR-058, branch `phase-6/assistant`.*
- [x] 6.3 Assistant panel: Explain mode (context = selection, wiring, serial, terminal, compile errors) and Suggest mode (proposed command list shown as a diff to accept). *Done 2026-12-17, ADR-059.*
- [x] 6.4 Electrical rule checks run on every AI change; warnings fed back to the model. *Done 2026-12-17, ADR-059.*
- [x] 6.5 **Local MCP server:** `cirku-mcp` sidecar (stdio) exposing Inspect, Build, Run, Observe tools, talking to the running app over a local socket with a per-session token; scoped to the open project; read-only vs read-write; rate limits on compile/run; "Connect an AI" screen with config for Claude Desktop and Claude Code. *Done 2026-12-17, ADR-060: `cirku mcp` (same exe, no window) + loopback socket with a per-session token; branch `phase-6/mcp`.*
- [x] 6.6 Every AI action stored as a project version with author `ai`; one-click undo. *Done 2026-12-17, ADR-059 (cloud versions marked " · AI edit"; no column).*
- [x] 6.7 Eval: an outside AI builds the smart-room template from a one-paragraph prompt via MCP. (Mico tested an outside AI over MCP on 2026-12-17: "its good".)
- [x] 6.8 Custom-part commands for the assistant and MCP: `get_part_spec_schema`, `create_custom_part`, `validate_custom_part`, `preview_custom_part`, `save_custom_part_local`, `upload_custom_part`. Eval: an AI makes a gizDuino from its datasheet and runs Blink on it. Done 2026-12-17 headless with a scripted fake model (ADR-061, ADR-062); not tried with a real model or datasheet.

**Exit gate:** Explain + Suggest work in-app; Claude Desktop or Claude Code connected over local MCP builds and runs a working project.

**Phase 6 closed 2026-12-17** (PRs 35–41). Follow-up UI polish: [[Viewport Tools v1]].

## Phase 7 — MVP polish and desktop launch
- [x] 7.1 Three templates: smart room, greenhouse, parking sensor (each with firmware, environment, dashboard); one uses a Pi gateway.
  - done 2026-12-19 (ADR-075): New project dialog with the three cards, one headless sim test per template. Not seen in the app.
- [ ] 7.2 Onboarding: first-run tour (includes toolchain setup), "build smart room in 15 minutes" guided lesson.
  - partly 2026-12-19 (ADR-075): 5-tip tour with the ADR-069 privacy card, lesson side panel (9 manual checkboxes), restart from Help. Left: the toolchain-setup step in the tour (not in the approved 5 tips), lesson steps do not tick themselves, nothing seen in the app.
- [ ] 7.3 Performance pass: LODs, instancing, worker count budget shown in UI, idle-cycle skipping. **Partly (ADR-074):** status-bar CPU budget chip done. **Left:** instancing of repeated parts (needs a scene refactor and a profile in the app), new LODs beyond the existing far-detail culling, idle skipping for AVR (guest boards already skip idle through their `sleep` call).
- [ ] 7.4 **(partly, ADR-076: config, CI job and specs written, not run; wiring by drag and per-template headless tests left; manual macOS checklist in e2e/README.md)** App e2e with WebdriverIO + `tauri-driver` (Windows, Linux) for the main flows; headless sim tests for each template in CI; manual macOS checklist.
- [ ] 7.5 Error and crash reporting (Sentry or similar, Rust and JS), privacy-respecting analytics, feedback button. Crash reports and usage stats are **off until the user says yes**: the first launch asks once, and both switches live in Settings → Privacy (Mico 2026-12-19, ADR-069).
  - partly 2026-12-19 (ADR-075): provider-agnostic wrapper, consent switches, Settings → Privacy, Send feedback form (prefilled GitHub issue), JS error hooks; endpoints are EMPTY so nothing is sent. Left: Mico picks a service and sets `VITE_CRASH_ENDPOINT` / `VITE_ANALYTICS_ENDPOINT` (and a feedback email); Rust crash reports; a Sentry SDK if wanted.
- [ ] 7.6 **(partly, ADR-076: release workflow, updater config with placeholder key, NSIS uninstall hook done; left: Mico's keys and accounts, SignPath step, latest.json feed, update UI, macOS Zig check, Linux Zig/ESP32 test, code signing policy page, see [[Release Setup]])** Release pipeline: (no hosted public Supabase, ADR-048; Mico’s project stays for development); **signed installers** (Windows via SignPath Foundation for open source, macOS Developer ID + notarization, Linux AppImage + .deb), code signing policy page; Tauri updater with a signed update feed.
  - From Phase 5 (2026-12-17): sign/notarise the first-use Zig download on macOS (or check it runs un-notarised from app data), test the Zig download and ESP32 compile on Linux, and have the uninstaller offer to remove `%LOCALAPPDATA%\Cirku` (Windows toolchains, ADR-053).
- [ ] 7.7 **(partly, ADR-076: apps/site static source with downloads, docs and Phase 10 stub; not deployed, the docs are written in Phase 10)** Landing page with downloads per OS and a docs site (full documentation is Phase 10); no pricing, there is no hosted cloud (ADR-048).
- [ ] 7.8 **(partly, ADR-076: single archive, first-launch unpack, AppImage back on; left: installer sizes from the first CI run, macOS toolchain signing)** Install budget: measure installer size per OS with the bundled AVR core (ADR-009); switch to a single archive if install time is slow; sign the bundled toolchain binaries for macOS notarization.
  - Linux AppImage is off in CI since Phase 2 (2026-12-16): linuxdeploy segfaults scanning the AVR ELF files in `usr/lib/Cirku/arduino-data` (reproduced in WSL; removing that folder makes it pass). Fix: ship arduino-data as a single archive resource and extract it on first launch (the 2.11 first-launch copy already shows progress), then re-enable AppImage (`--bundles` in `.github/workflows/ci.yml`).

Added by Mico 2026-12-18 ("some additions for phase 7, its the polishing part right?"), ADR-068. UI steps (7.10–7.13) start with a written description for Mico's approval before any code (ADR-015).
- [x] 7.9 **Behaviour scripts run in the simulation:** a custom part's `behaviour.js` (Part Builder, ADR-026; today only sandbox-tested, not run live) runs in the live simulation inside the same locked-down worker (no network, storage or DOM; time limit per step; seeded and deterministic, same result every run). The AI tools (`create_custom_part`, assistant Suggest mode) can send a script with the part; Cirku test-runs it before Save and shows what it did. AI-made scripts keep the "AI-made, unverified" badge until the user saves them.
- [x] 7.10 **Splash screen:** shown while the app window starts (Cirku logo, version), so a cold start never shows a blank window.
- [x] 7.11 **Loading animation:** the Cirku logo animated (instead of spinners) for app start, opening a project and long compiles or downloads.
- [x] 7.12 **Wiring polish (done; ADR-074 added the 120 ms slide-in, the glow on the target holes and the sink check; ADR-080 added female header sockets on the Uno and Mega):** attaching wires is faster in big scenes (fewer re-solves and redraws while dragging), and male pins snap smoothly onto breadboard holes and female headers (snap preview, magnet range, the pin seats at the right depth).
- [x] 7.13 **Part Builder XYZ fields:** the X/Y/Z position (and rotation/size) fields can be dragged or changed with the scroll wheel (Shift for fine steps), and the body part moves live in the preview as the number changes.
 with outside testers who install from the download page on Windows and macOS.

## Phase 8 — After MVP (order to be decided)
**First in Phase 8: Real-internet IoT bridge** (added by Mico 2026-12-19, "yup, put it in phase 8"; ADR-077). Users test the code of their own website, app or backend against hardware simulated in Cirku, before buying anything. Builds on the Phase 5 network model, MQTT broker, HTTP mock and packet inspector (5.3–5.5, 5.10), so it is an outbound bridge plus sensor controls, not a rebuild. Example: a plant monitor (ESP32 + soil moisture sensor + DHT22 + pump relay) posts readings to the user's API and turns the pump on when the user's app sends a command back.
- [x] 8.1 **"Real network" switch per project:** *(done 2026-12-20, ADR-082 + ADR-084, PR 76)* off by default (calls go to the built-in broker and HTTP mock as today). On: HTTP/HTTPS and MQTT calls from simulated ESP32 / ESP8266, Pico and Pi (`HTTPClient`, `WiFiClient`, PubSubClient-style MQTT, Python `requests`, `paho-mqtt`, sockets) go out to the real internet through a bridge in the Tauri (Rust) side; responses and incoming messages come back into the sim. Per-host choice possible (e.g. real for `myapp.com`, mock for the rest). Saved in the project; UI: describe for Mico's approval first (ADR-015).
- [~] 8.2 **Two-way data:** *(HTTP(S) + MQTT(S) through the Rust bridge done, ADR-082; client certificates later)* HTTP responses, MQTT subscriptions from a real broker (HiveMQ, Mosquitto, EMQX, AWS IoT, Adafruit IO; TLS and username/password, client certificates later) and polling/webhook-style commands reach the firmware, so the user's app can switch the pump. Covers the older "bridge to real MQTT brokers" idea. Needs TLS on the ESP32 HAL (today a known gap: no TLS); the bridge can do TLS on the sim's behalf so sketches using `WiFiClientSecure` work.
- [x] 8.3 **`localhost` support:** *(2026-12-20, ADR-082)* a simulated board can reach the user's own dev server on their PC (`http://localhost:3000`, `127.0.0.1`, a LAN address), shown in the firmware as a reachable host, so a website or app in development gets live readings.
- [x] 8.4 **Sensor value controls:** *(2026-12-20, ADR-083: slider + curve box in the Part inspector, `SensorCurveSection.vue`; not seen in the app yet)* sliders on each sensor while running, and scripted curves saved in the project (e.g. soil drying over a day and jumping back after watering, temperature following a day/night curve, random noise, step events), with fast-forward so a day of readings can be sent in minutes. Builds on the Phase 3 environment fields and part inspectors.
- [x] 8.5 **Packet inspector shows real traffic:** *(done 2026-12-20, ADR-082 + ADR-084, PR 76)* each real request and response (method, URL, status, headers, body, timing) and each real MQTT publish/subscribe, marked "real" vs "mock"; copy as cURL; failed calls (DNS, timeout, TLS, refused) shown with the reason the firmware sees.
- [x] 8.6 **Safety:** *(done 2026-12-20, ADR-082 + ADR-084, PR 76)* the first time a project tries to reach the internet, a prompt names the hosts and asks Allow once / Always for this project / Block; an opened shared or template project never sends anything until the user allows it; rate limits per board (so a runaway `loop()` cannot flood someone's API); secrets (API keys, broker passwords) stored outside the shared `.cirku` file, in the OS keychain; nothing goes through a Cirku server.
- [x] 8.7 **Plant monitor example + tests:** *(2026-12-20, ADR-083; Rust bridge tested against a local HTTP server and a tiny local MQTT broker (`cargo test --lib realnet`, not in CI: CI does not run cargo tests))* a template that posts readings to a user-set URL and accepts pump commands, with a tiny sample server (Node) in the docs; tests against a local HTTP server and a local MQTT broker in CI (no real internet), and a determinism note (real network runs are marked non-deterministic in test runs).

**Exit gate (bridge):** a plant monitor built in Cirku posts soil moisture and temperature to the user's local dev server and to a public MQTT broker; the user's web page shows the live values, its button turns the simulated pump on, the soil curve rises again, and every call shows in the packet inspector as "real".

**Real boards over USB** (Mico picked 2026-12-20, [[Real Boards USB v1]], ADR-085):
- [x] 8.8 Port list and board detection (`arduino-cli board list`), Settings → Hardware. *(done 2026-12-20: PR 78)*
- [x] 8.9 Upload to board for AVR (Uno, Nano, Mega, Pro Mini) and Pico: toolbar button, confirm, progress, plain errors. *(done 2026-12-20: PR 78)*
- [x] 8.10 Real serial source in the Serial Monitor and Plotter (Rust `serialport`, baud, DTR reset). *(done 2026-12-20: PR 78)*
- [x] 8.11 ESP32 real build + upload (`esp32:esp32` core on first use, esptool). *(done 2026-12-20: PR 78; not yet tried on a real ESP32)*
- [x] 8.12 User-only commands; AI reads real serial only while the user has it open. *(done 2026-12-20: `read_real_serial` MCP tool, read-only, open ports only)*
- [x] 8.13 Tests: Rust unit tests with fake ports, UI tests with mocked invoke, a real Uno on Mico's PC. *(done 2026-12-20: Rust unit tests + pty pair, UI tests with mocked invoke, Linux e2e `usb-serial.e2e.mjs` with a socat pair; the real Uno test on Mico's PC is still to do)*

**Read-only web viewer** (Mico picked + approved screens 2026-12-21, [[Web Viewer v1]], ADR-088):
- [x] 8.14 Viewer shell: Vue + TresJS in `apps/share-page`, loads the share and draws the scene (Low graphics). *(done 2026-12-21: Joshua; read-only `view` tool in SceneRig)*
- [x] 8.15 Part, Code and Wiring panels; selection and wire highlight. *(done 2026-12-21)*
- [x] 8.16 Phone layout, loading screen, no-WebGL fallback. *(done 2026-12-21)*
- [x] 8.17 Host on GitHub Pages (`/Cirku/p/?s=<slug>`), LFS models in the Pages build, app Share link points there. *(done 2026-12-21: needs repo variables SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY)*
- [x] 8.19 Run button on the shared page for every board type (ADR-114, [[Web Viewer v1]] section H). *(built 2026-12-24; to do: live database migration, iPhone/Safari and slow phone check)*
- [ ] 8.18 Tests: document → view model unit tests, Playwright check on a sample share, PRIVACY.md note. *(unit tests + PRIVACY note done 2026-12-21; check on a real share link still to do)*

**Other Phase 8 items:**
- Custom chips (chip plugin slot): moved to **Phase 12** (Mico, 2026-12-20, ADR-086).
- Pi level 2, full Linux: moved to **Phase 12** (Mico, 2026-12-20: "the current setup for raspberry pi is ok for now", ADR-086).
- ESP32 through Espressif QEMU: moved to **Phase 12** (Mico, 2026-12-21, ADR-087).
- Remote MCP for cloud projects. (Read-only web viewer: steps 8.14–8.18 above.)
- BLE and LoRa; MicroPython; AI Build mode; scenario scripting + fast-forward (sensor curves start in 8.4).
- Community part and model library; classroom features (assignments, auto-graded tests); Realtime collaboration; headless CI runner; STEP import; ngspice analog mode; WebGPU renderer; local AI models.

## Phase 9 — Cameras, logic gate ICs and expansion boards
Added by Mico 2026-12-16 ("put it in next of the last phase"). Needs Phase 5 (ESP32 layer, Pi Tier 1 with Pyodide) and the Phase 3 world.
- [x] 9.1 **Virtual camera part:** camera modules (OV2640 for ESP32-CAM, Pi Camera Module v2/v3) with a lens position and field of view; the app renders the 3D scene from that spot into an offscreen target at the module's resolution (QVGA–UXGA for OV2640). On Low graphics (3.10) frames are smaller and less frequent.
- [x] 9.2 **Picture sources:** 3D scene from the camera's spot (default: walking person and day/night show up), the user's webcam, or an image/video file, chosen in the camera's inspector. Webcam access only after the user picks it (OS permission prompt).
- [x] 9.3 **ESP32-CAM:** `esp_camera_init` / `esp_camera_fb_get()` in the ESP32 layer return real JPEG frames from 9.1/9.2; the CameraWebServer example streams through the virtual network to a browser view; photos to a virtual SD card.
- [x] 9.4 **Pi camera:** a `picamera2` stand-in in the Pyodide (Tier 1) layer returning frames; OpenCV (Pyodide build) so face/motion-detection scripts run.
- [x] 9.5 **Camera preview panel:** see what the camera sees while running (UI: describe for Mico's approval first, ADR-015); frame rate and resolution shown.
- [x] 9.6 Determinism: in 3D-scene mode the same seed gives the same frames (fixed render settings); webcam/video sources are marked as non-deterministic in test runs.
  - done 2026-12-21 (branch `phase-9/cameras`): ESP32-CAM, Pi Camera v2/v3, picture sources, Camera tab, lockstep frames. ADR-095, ADR-096.

**Logic gate ICs** (added by Mico 2026-12-16, "in phase 9, we need to also add IC gates"). They need only the Phase 2 circuit solver, so they can be moved earlier if Mico wants.
- [x] 9.7 **Gate IC parts (DIP-14, 74HC series, 2–6 V):** 74HC00 quad NAND, 74HC02 quad NOR, 74HC04 hex NOT, 74HC08 quad AND, 74HC32 quad OR, 74HC86 quad XOR, 74HC14 hex Schmitt-trigger NOT. Real pinouts (pin 7 GND, pin 14 VCC), notch and pin-1 dot on the 3D model; they sit across the breadboard centre gap like real chips.
- [x] 9.8 **Gate behaviour in the solver:** outputs follow the truth table only when VCC and GND are connected; input thresholds from VCC (HC levels); outputs drive like a real HC output (about 25 mA limit); a short propagation delay (~10 ns) so ring oscillators still settle; deterministic. Problems panel: floating inputs ("input pin 2 of U1 is floating"), missing power, two outputs shorted together.
- [x] 9.9 **Using them:** gates drive LEDs and Arduino inputs and can be driven by Arduino outputs, buttons and switches; the inspector shows each gate's live input/output levels (UI: describe for Mico's approval first, ADR-015). The 74HC595 shift register is built here too, because the L293D motor shield (9.11) needs it. Later in the same family if Mico wants: 74HC74 flip-flop, 4000-series CMOS (CD4011, CD4081). *(Ticked 2026-12-21: the chip inspector is complete against [[Phase 9 UI v1]] section A: pinout drawing, level dots with voltage tooltip, gate table, dimmed with "No power" note, 595 shift/latch strips, same tooltip on hover in 3D, all with tests. Gates driving LEDs and being driven by an Uno / buttons are tested; a gate output read by an Arduino input has no test of its own.)*

**Expansion boards** (added by Mico 2026-12-21, "for phase 9 lets add also the expansion boards for some controllers"; ADR-089). Boards that plug on top of (or under) a controller: Arduino shields, ESP32/ESP8266 base boards, Raspberry Pi HATs. Generic names and no brand logos (ADR-004). They build on the Uno/Mega header sockets (7.12, ADR-080) and the existing part behaviours (L298N, relay, LCD 1602, the virtual network), so most of the work is mounting and pin routing, not new chips.
- [x] 9.10 **Mounting (stacking) system:** a new "expansion board" part kind that snaps onto a host board instead of the breadboard: a shield onto the Uno/Mega header sockets, a HAT onto the Pi 4/5 40-pin header, an ESP32 DevKit / NodeMCU down into a base board. The mount is saved in the `.cirku` file (host part + header), moves with the host, and can be undone like any edit. Each expansion board's own pins are mapped to the host's pins (so the solver sees one net, no wires needed), and pass-through female headers re-expose the host pins so wires and a second shield can still plug in. Problems panel: two mounted boards using the same pin for different jobs ("Motor shield and Ethernet shield both use D10"), a shield on a board it does not fit (Uno shield on a Pi), 3.3 V boards on 5 V shields. Project API / MCP: `add_part` takes a `mountOn` host so outside AIs can stack boards too.
- [x] 9.11 **Arduino shields, first set (Uno and Mega):** Sensor shield v5 (every pin broken out as G-V-S 3-pin headers for servos and sensor modules, plus I2C/serial headers); Prototype shield with a mini 170 breadboard on top; LCD keypad shield (16x2 LCD on D4–D9 plus five buttons read on A0 through a resistor ladder, so the standard `LiquidCrystal` + `analogRead(A0)` sketches work); L293D motor shield (4 DC motors or 2 steppers, 2 servo headers; driven through its 74HC595 like the real one, so the common "AFMotor"-style sketches work; reuses the 74HC595 from 9.9); 4-relay shield (D4–D7, reuses the relay part's behaviour).
- [x] 9.12 **Ethernet shield (W5100, Uno/Mega):** the standard `Ethernet` library talks over SPI (D10 CS, D11–D13) to a simulated W5100 that joins the existing virtual network (Phase 5) as a wired device behind the virtual router: DHCP, `EthernetClient`/`EthernetServer`, HTTP, MQTT through PubSubClient, and the real-internet bridge (8.1–8.7) when the user turns it on. The SD socket on the shield shares the virtual SD card from 9.3. Network panel shows the shield's MAC/IP like a Wi-Fi board.
- [x] 9.13 **ESP32 and ESP8266 base boards:** a 38-pin ESP32 DevKit expansion base (each GPIO on a G-V-S header, screw terminal or DC jack power in, 5 V/3.3 V rails), a NodeMCU base board for the ESP8266 NodeMCU (same idea, 6–24 V input), and the ESP32-CAM-MB USB programmer base so an ESP32-CAM (9.3) uploads and opens Serial like a normal board. The power input feeds the board's 5 V/3.3 V nets in the solver, so a 12 V adapter on the base powers the ESP32 and the servos on the 5 V rail.
- [x] 9.14 **Raspberry Pi HATs, first set (Pi 4 B and Pi 5):** 40-pin GPIO breakout ("T-cobbler" style, a ribbon + breadboard adapter so Pi pins reach the breadboard by name); Sense HAT (8x8 RGB LED matrix, 5-way joystick, temperature/humidity/pressure and IMU on I2C, with a `sense_hat` Python stand-in in Pi Tier 1 so the usual examples run; readings follow the world and the sensor curves); 3-relay HAT; motor driver HAT (PCA9685 PWM + TB6612 for 2 DC motors / 1 stepper, with an `adafruit_motorkit`-style stand-in). I2C HATs use the Tier 1 bus shims (`smbus2`/`board`/`busio`).
- [ ] 9.15 **3D models (Blender, wave 6):** models for every board in 9.11–9.14, following the blender-part-asset skill (real header positions so mounting lines up, generic silkscreen, no logos), with a review sheet for Mico before they ship.
- [x] 9.16 **Templates, docs and the AI skill:** one starter template per family (sensor shield + servo, LCD keypad menu, motor shield car, Ethernet web server, ESP32 base + 12 V pump, Sense HAT weather display); part datasheets in the parts panel; the circuit-building skill for outside AIs (`get_building_guide`) learns when to mount a shield instead of wiring, and the pin-conflict rule. *(Built 2026-12-21, ADR-097: nine templates in the New project dialog — Sensor shield + servo, LCD keypad menu, Motor shield car, Ethernet web server (DHT22), ESP32 base with pump and servo, Sense HAT weather, ESP32-CAM stream, Pi camera motion detector, Half adder — each with prebuilt firmware and a headless sim test; datasheet test for every Phase 9 part; circuit-building skill section 3f. Phase 9 exit gate: `apps/desktop/src/sim/phase9.exitGate.test.ts`.)*
- [x] 9.17 **Mounting UI** (UI: describe for Mico's approval first, ADR-015): how a dragged shield shows where it will land on a board, how a stacked board is picked/removed, and how the inspector shows which host pins it uses.

**Exit gate:** an ESP32-CAM sketch streams the 3D room to a browser view, and a Pi Python script with OpenCV detects the walking person. A half adder built from a 74HC86 and a 74HC08 on the breadboard, driven by two buttons, lights the right LEDs. An Uno with an Ethernet shield and a sensor shield stacked on it serves a web page with a DHT22 reading to the virtual browser, a Pi 4 with a Sense HAT shows the room temperature on its LED matrix, and an ESP32 on an expansion base drives a servo from the base's 5 V rail.

**Release:** when Phase 9 passes its exit gate, tag and publish **v1.0.0** (Mico, 2026-12-21: "after phase 9, I think its good to release a v1.0.0").

## v1.0.2 — Custom controls for user-built parts
Agreed by Mico 2026-12-22; screens in [[Custom Controls v1]] approved the same day.
- [x] CC.1 Data model, checklist and file format
- [x] CC.2 Simulation: control values to scripts, pin connections and pin voltages
- [x] CC.3 Copies of built-in input parts keep their controls
- [x] CC.4 Part builder "Controls" section
- [x] CC.5 Inspector and 3D controls (after the v1.0.1 RFID work is merged)
- [x] CC.6 Outside AIs: `controls` input, `set_control`, building guide
- [x] CC.7 Tests, example keypad and joystick (`examples/custom-parts/`), exit gate
- [x] CC.8 Onboard potentiometers on the built-in modules and on user-built boards (added by Mico 2026-12-22, section G)

Built on `feat/custom-controls` (ADR-099). Not run in the Windows app yet.

## Phase 10 — Website and manual
Changed by Mico 2026-12-22 ("because phase 11 is that gives us money for support, the phase 10 which is the addition of use your own supabase will be changed to making of the documentations"). [[Decisions]] ADR-101. The old Phase 10, "Use my own Supabase", is dropped; its steps are in the git history of this file. Scope, in Mico's words: "dropped completely, phase 10 will be about the manual, how to use cirku, every features guide, limitations, benefits, and etc." Order settled the same day: "how about we make the website in phase 10 and the manual there, the marketplace will be put in phase 11". So Phase 10 builds the Cirku website with the whole manual on it, and Phase 11 adds the marketplace to that website. Screens: [[Website and Manual v1]].

Readers, in this order: people building their first circuit, people who know Arduino and want one answer, part makers (they fill the Phase 11 marketplace), contributors. The website is a Next.js app in its own repo, [Cirku-web](https://github.com/M1cko25/Cirku-web), hosted free on Vercel (ADR-102); the web viewer (`/p/`) stays on GitHub Pages. Every guide is checked against the released app, not written from the plan.
- [x] 10.1 **Website (Next.js on Vercel):** new home page and download section, and the manual written in Markdown with a sidebar, search, code blocks with a copy button, light/dark and a phone layout. Old Pages links (`docs/getting-started.html`) forward to the new site and the web viewer (`/p/`) keeps working. UI in [[Website and Manual v1]] and Figma, approved by Mico 2026-12-23, build brief in Cirku-web `docs/design/BRIEF.md`.
- [x] 10.2 **Start here:** a "Why Cirku" page (what it is for, its benefits, when a real board is still needed); install on Windows, macOS and Linux (including the warning Windows shows for an unsigned installer), first launch, and a "blink an LED" tutorial from an empty project to a running board.
- [x] 10.3 **Using the editor:** starts with a list of every feature in the app, each linked to its guide in 10.3–10.8; a feature without a guide keeps this phase open. Placing and wiring parts, breadboard and 2D view, code and compile, Run / Stop, Serial Monitor and plotter, the Problems list, room and 3D model import, saving and sharing, settings and shortcuts.
- [x] 10.4 **Boards and network:** one page each for Arduino, ESP32 / ESP8266, Pico and Raspberry Pi with what runs and what does not; shields, HATs and base boards; cameras; Wi-Fi, MQTT, dashboard and packet inspector; Real network; uploading to a real board over USB.
- [x] 10.5 **Parts reference:** one page per built-in part (pins, voltages, properties, controls, known limits), generated from the part manifests in `packages/parts` at build time so it cannot go out of date. A test fails when a part has no page.
- [x] 10.6 **Template tutorials:** one page per starter template: what it shows, the wiring, the code explained, something to change.
- [x] 10.7 **Make your own part:** the Part Builder, controls, onboard potentiometers, behaviour scripts (inputs, outputs, limits), `.cirkupart` files, with the keypad and joystick from `examples/custom-parts/` worked through. This is the guide marketplace creators start from.
- [x] 10.8 **AI:** the built-in assistant with your own key, connecting Claude and other apps over MCP, and a command list generated from the `packages/project-api` schemas.
- [x] 10.9 **Help pages:** troubleshooting (compiler download, serial port not listed, no Wi-Fi, silent or dark parts), FAQ, privacy, and one **Limitations** page: everything Cirku does not simulate or only approximates, by board, part, network and AI, collected from the "Limits" in [[Decisions]] and the known gaps in [[Project State]].
- [x] 10.10 **Contributors:** README brought up to date (it still says Phase 0), `CONTRIBUTING.md` (setup, tests, pull requests, adding a part), and a short architecture page that points into the vault.
- [x] 10.11 **Links from the app:** Help → Documentation, and "Learn more" on part pages and error messages. UI: describe for Mico's approval first (ADR-015).
- [ ] 10.12 **Checks:** CI fails on broken links and on tutorial sketches that do not compile; screenshots retaken from the current release; the "Use my own Supabase" stub and its links removed from the site.

Status 2026-12-23: the first version of the site is merged in Cirku-web (PR 1): home, Why Cirku, Install, Blink an LED, Limitations, one page per part and per template, search. Not ticked yet: 10.1 needs the site online and the old Pages links forwarded, 10.2 needs the first launch guide, 10.5 lacks known limits, 10.6 lacks wiring and code, and 10.9 lacks troubleshooting and FAQ.

Later on 2026-12-23: a manual page for every feature is merged (Cirku-web PR 2), which covers the text of 10.2–10.4 and 10.7–10.9. Still open: the packet list screenshot from the installed app (the others were added in PR 3), running the example code in the app, the code explanations in 10.6, 10.10 and 10.11.

2026-12-24: 10.1 (the old Pages links forward), 10.6 and 10.10 are done. Open: running the example code in the app, 10.11, and in 10.12 the check that manual sketches compile (the link check runs in Cirku-web's CI).

Later on 2026-12-24: each step was checked against what is built. The gaps found are filled (Cirku-web branch `feat/manual-checks`, app branch `feat/phase-10-rest`): the feature list (10.3), a description and limits for every part (10.5), the keypad worked through (10.7), the AI command list (10.8) and missing limits (10.9), so 10.2-10.5 and 10.7-10.9 are ticked. In 10.12 a CI job now compiles every example, and no "Use my own Supabase" stub is left. 10.11 is built ([[Links to the Manual v1]], approved by Mico). Open: in 10.12 new screenshots from the current release.

Order: 10.1, 10.2 and 10.10 first (they help the SignPath reapplication and new visitors), then 10.3–10.9, then 10.11 and 10.12. English only for now.

**Exit gate:** the website is live with the whole manual; someone who has never used Cirku installs it, finishes the blink tutorial and builds one template using only the manual; every feature on the list has a guide; every built-in part has a page; a new contributor gets the app running from `CONTRIBUTING.md`; CI link and sketch checks pass.

## Phase 11 — Cirku marketplace (website and app)
Added by Mico 2026-12-17 ("the components can be sell, bought, or share for free by users"). Scope widened 2026-12-24 ("I want not only users can sell their parts but can sell their whole setup, code, circuit, even world"). Plan and screens approved by Mico 2026-12-24: free sharing first, 5 free listings per person, then a subscription for more. [[Decisions]] ADR-049 and ADR-109. Screens: [[Marketplace v1]].

Five kinds of listing, each a Cirku file with only some sections kept: **part**, **code**, **circuit**, **world** and **whole setup** (all of them). The marketplace is part of the Phase 10 website. Its tables live in this repo's `supabase/migrations`, because one Supabase project has one migration history; payment code stays outside this GPL repo.

**Stage 1: free sharing**
- [x] 11.1 **Screens approved** by Mico ([[Marketplace v1]], ADR-015) before any code. Approved 2026-12-24.
- [x] 11.2 **Website:** sign-in with the Cirku account, listings, listing page, search and filters, your listings. The manual stays open without an account; the "no accounts" rule in Cirku-web changes for the marketplace pages only.
- [x] 11.3 **Publish from the app:** "Publish to marketplace" on a project or custom part, with the choice of what to include. Checks: file valid, no passwords or keys in the code, who made each custom part and 3D model, no unchanged template. Real network settings are always removed. The listing is a fixed copy.
- [x] 11.4 **Marketplace panel in the app:** Browse, Get, and My library (re-download on another PC after signing in, updates).
- [x] 11.5 **Add to the open project:** place a circuit, world or code file into a project that is already open, with new ids and without changing what is there. New work: today a project can only be opened whole.
- [ ] 11.6 **Review, reports and limits:** review queue, ask for changes, reject, report button, takedown, ratings. 5 live listings per person (free or paid; taking one down frees its place), 10 MB per file, 5 pictures of 1 MB, a daily download limit. Lower the cloud save space from 500 MB to 100 MB per person after checking what people use now. The change to 100 MB is written and tested on branch `feat/cloud-100-mb`; the live migration waits for Mico (usage query at the top of the file).
- [x] 11.7 **Licences for free items:** CC0, CC BY or CC BY-SA, chosen by the maker.
- [ ] 11.8 **Starter catalogue:** Cirku's own free parts and a few whole setups, so the store is not empty. Ready to publish: `examples/marketplace/` (three setups with pictures and texts) and the two parts in `examples/custom-parts/`.

**Stage 2: subscription** ("Cirku Plus", a working name). **On hold since 2026-12-25** until Cirku has many users ([[Decisions]] ADR-118). Everything stays free, with 5 live listings per person.
- [ ] 11.13 **Ask Paddle in writing** whether selling marketplace space is allowed under its no-marketplaces rule. If not, wait for PayMongo.
- [ ] 11.14 **Subscription:** ₱999 a year for 50 live listings, 50 MB files and 2 GB in total. Page, checkout, renewal, cancelling. When it ends nothing is deleted: the maker picks 5 listings to keep live. No app feature is ever locked. Until it opens, 5 is a hard stop.

**Stage 3: paid sales**
- [ ] 11.9 **Payments:** PayMongo linked accounts with split payments (ADR-109, ADR-110). Needs a registered business and PayMongo's approval. Cirku's share is 20 %. Sellers in the Philippines at first; free sharing is open to everyone.
- [ ] 11.10 **Hosting:** a paid Vercel plan (the free one is non-commercial only) and a paid Supabase plan before the first subscription or sale.
- [ ] 11.11 **Seller checks, prices, checkout, receipts, refunds** and a sales page. Paid pages show what the item does (pictures or a short video), its boards, number of parts, contents and ratings; the wiring, code and project file stay on the server until it is paid (ADR-113). Sellers are warned about breadboard photos when they publish, and about share links to a project they sell. Each copy carries its purchase number, and share links are off for projects that contain bought items.
- [ ] 11.12 **Legal:** seller terms, buyer licence, refund policy, privacy update and tax duties, checked by a professional before paid sales open.

**Exit gate:** a seller publishes one free part and one paid whole setup; a buyer on another PC gets both, opens the setup and runs it; the seller sees the sale minus Cirku's share.

## Phase 12 — Advanced emulation: custom chips, full Linux on Pi, ESP32 in QEMU
Both moved here from Phase 8 by Mico on 2026-12-20 ("lets put it in phase 12"; "also put the full linux in pi in phase 12, the current setup for raspberry pi is ok for now"), after the marketplace (Phase 11). [[Decisions]] ADR-086.

**Custom chips (chip plugin slot).** Originally added by Mico 2026-12-18, ADR-068, research [[Custom Chip Support]]: a "chip backend" plugin interface so users add chips Cirku can't emulate (STM32, nRF52, SAMD, RISC-V) without changing Cirku. Backends: Renode (MIT) as a sidecar first, WASM emulator plugins in a worker, QEMU forks only out of process (GPL-2.0). Users bring their own compiler for those chips. **Prove it on one board first (STM32 Blue Pill)**: blink, a sensor over I2C, SPI display and serial at usable speed, before more boards. Not covered: Wi-Fi/BLE radios, timing-exact tricks, big scenes with many plugin boards. Effort (~5–7 person-weeks) and speed are Ken's estimates, not checked. [[Decisions]] ADR-068, ADR-086.
- [ ] 12.1 Chip backend plugin interface (how a backend loads firmware, exposes pins, buses and serial to the sim).
- [ ] 12.2 Renode sidecar backend, proved on one board: STM32 Blue Pill (blink, an I2C sensor, an SPI display, serial at usable speed).
- [ ] 12.3 Bring-your-own compiler for those chips; UI described for Mico's approval first (ADR-015).
- [ ] 12.4 More boards (nRF52, SAMD, RISC-V) and WASM emulator plugins only after the Blue Pill proof.

**Pi level 2, full Linux.** `qemu-system-aarch64` sidecar on the `virt` machine with a Cirku Debian image and `cirku-bridge` (gpio-sim, virtio-serial, virtio-net), serial console in the terminal, snapshots for fast start ([[Linux Board Simulation]] Tier 2, ADR-007). Images downloaded on demand. Until then Pi boards stay on Tier 1 (Pyodide + GPIO shims), which Mico finds enough for now.
- [ ] 12.5 QEMU aarch64 `virt` sidecar + Cirku Debian guest image, downloaded on demand (licence check for the image).
- [ ] 12.6 `cirku-bridge`: GPIO via gpio-sim, virtio-serial, virtio-net into the simulated network.
- [ ] 12.7 Serial console in the terminal, snapshots for fast start; UI described for Mico's approval first (ADR-015).

**ESP32 in Espressif QEMU.** Run the exact ESP32 firmware image in Espressif's QEMU fork (GPL-2.0, so only as a separate sidecar process). Checked 2026-12-21: it emulates the CPU, flash, UART, timers, eFuse and crypto, but **not** Wi-Fi, Bluetooth, the GPIO matrix, ADC/DAC, I2C, SPI or RMT ([Zephyr Espressif QEMU docs](https://docs.zephyrproject.org/latest/boards/espressif/common/qemu.html)), so a QEMU ESP32 could not drive pins, read sensors or use the network in the scene. Today's HAL simulator (ADR-046/052) already does all of that, so this waits until Cirku can add its own GPIO/ADC/I2C bridge and a Wi-Fi shim (open_eth) to that fork, or Espressif adds them.
- [ ] 12.8 Re-check Espressif QEMU's peripheral list; decide between a Cirku fork with a pin/ADC/I2C bridge and waiting.
- [ ] 12.9 QEMU sidecar on first use, firmware built with the real `esp32:esp32` core (same build as Upload, ADR-085), serial in the monitor; UI described for Mico's approval first (ADR-015).
