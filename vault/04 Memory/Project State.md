---
tags: [memory, state]
updated: 2026-12-23
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 6 — AI: closed 2026-12-17.** All steps 6.0–6.8 merged to `main` (PRs #35–#41, including the Connect an AI dialog fix). Mico tested an outside AI over MCP ("its good"), which covers 6.7 and the exit gate. Phase 5 is complete (PRs #26–#34, incl. ESP8266/ESP-01 code support).

## Phase 8 (started 2026-12-20)
Real-internet bridge first (ADR-077). Engine, Rust bridge, sensor curves and the plant monitor template are on branch `phase-8/real-network` (ADR-082, ADR-083). UI A–D by Joshua on `phase-8/real-network-ui`; UI E (sensor slider + curve box, `SensorCurveSection.vue`) done on the same branch. See the 2026-12-20 Handoff Log entry.

## Phase 9 (approved 2026-12-21, built 2026-12-21)
**Built:** 9.1–9.14, 9.16 and 9.17 are done; only 9.15 (Blender review sheets) waits for Mico's review. Then the v1.0.0 release.

Cameras 9.1–9.6, logic gate ICs 9.7–9.9 (74HC595 included), expansion boards 9.10–9.17 (ADR-089). Build order: gate ICs + 74HC595 first (no UI needed), then mounting + shields/bases/HATs, then cameras. UI steps (9.5 camera preview, 9.9 gate inspector, 9.17 mounting) need a written description approved by Mico first (ADR-015).

## Last session
2026-12-24 — Claude (Opus 5.6): **v1.1.0 is prepared** (PR 117). It holds everything since v1.0.5: water (PR 114), fire and smoke (PR 116), rebuilt templates (PR 113), the logo (PR 112) and wire joints (PR 115). Decided by Mico; v1.0.6, v1.0.7 and v1.0.8 are not released. **Next:** the lag test on Mico's laptop, merge PR 117, tag `v1.1.0` on its merge commit (Mico's typed OK), publish, then the manual pull request in Cirku-web.
2026-12-23 — Claude (Opus 5.6): **fire and smoke simulation is built** for v1.0.8 (branch `claude/project-thread-r30mmj`, ADR-106, [[Fire and Smoke Simulation v1]]). The version is not bumped: v1.0.6 and v1.0.7 go first. **Next:** the lag test on Mico's laptop (section F of the design), then Mico tests and merges, and the manual page in Cirku-web.
2026-12-24 — Claude (Opus 5.6): **the Settings button is gone from the top bar** (branch `claude/project-thread-81fe11`); Settings stays in the Cirku menu and on Ctrl+,. **Next:** Mico merges it (PR 119) before the `v1.1.0` tag; it ships in v1.1.0.
2026-12-23 — Claude (Opus 5.6): **sleeves on loose leads, bare tips in screw terminals** for v1.0.7 (branch `claude/project-thread-00zgzt`, ADR-105, [[Wire Joints v1]]). **Next:** Mico checks the look; merge only after the `v1.0.6` tag is out.
2026-12-23 — Claude (Opus 5.6): **water simulation is built** for v1.0.6 (branch `feat/water-simulation`, ADR-104, [[Water Simulation v1]]). Version 1.0.6 is bumped on it. **Next:** Mico tests and merges PR 114, tag `v1.0.6`, publish, then the manual page in Cirku-web.
2026-12-23 — Claude (Opus 5.6): **starter templates follow the circuit-building skill** for v1.0.6 (branch `feat/template-circuits`). **Next:** Mico looks at them and merges; v1.0.6 also waits for the logo and water simulation work, then the version bump.
2026-12-23 — Claude (Opus 5.6): **buzzer sound rings sit on the buzzer again** (PR 110, merged) and **v1.0.5 is prepared** (branch `release/v1.0.5`). **Next:** merge it, tag `v1.0.5` on main from Mico's PC, Mico publishes the draft.
2026-12-23 — Claude (Opus 5.6): **moving objects are built** for v1.0.4 (branch `feat/moving-objects`, ADR-103, [[Moving Objects v1]]). **Next:** Mico tests and merges, tag `v1.0.4`, publish, then merge the manual pull request in Cirku-web.
2026-12-22 — Claude (Opus 5.6): **Phase 10 is now the website and manual, the marketplace joins it in Phase 11** (ADR-101, branch `plan/phase-10-docs`, plan only); "Use my own Supabase" is dropped. The site (PR 1) and a manual page for every feature (PR 2, 43 pages) are merged in Cirku-web (2026-12-23, ADR-102). The site is live at https://cirku-web.vercel.app. **Next:** v1.0.3 (New project window fix), then the packet list screenshot, tutorial explanations, 10.10 and 10.11.
2026-12-22 — Claude (Opus 5.6): **v1.0.2 prepared** (branch `release/v1.0.2`): buzzer fixes and the custom controls first planned as v1.1.0 (Mico's choice). **Next:** merge it, tag `v1.0.2` on main from Mico's PC, Mico publishes the draft.
2026-12-22 — Claude (Opus 5.6): **buzzers sound on every board** (PR 104 merged; Raspberry Pi on branch `feat/pi-buzzer-tones`, ADR-100). Merged (PR 105).
2026-12-22 — Claude (Opus 5.6): **custom controls and onboard potentiometers are built** (v1.1.0, CC.1–CC.8, [[Custom Controls v1]], ADR-099) on branch `feat/custom-controls`. **Next:** v1.0.1 is released from main first; then Mico tests and merges this one for v1.1.0.
2026-12-22 — Claude (Opus 5.6): planned custom controls for user-built parts (v1.1.0, [[Custom Controls v1]], branch `plan/custom-controls`). **Next:** Mico approves the screens, then CC.1.
2026-12-22 — Claude (Opus 5.6): **RC522 RFID, MQ-135 and IR obstacle now simulate** on branch `feat/rfid-gas-ir-sensors` (ADR-098, [[RFID Gas IR UI v1]]). **Next:** Mico tests and merges it, then release v1.0.1 (with the import fix, already merged).

2026-12-22 — Claude (Opus 5.6): fixed 3D model import, broken for every file in v1.0.0 (branch `fix/model-import-clone`, see [[Handoff Log]]). **Next:** merge it and release the fix.

2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 9 is built.** Step 9.16 done on branch `phase-9/templates` (ADR-097): nine starter templates in the New project dialog (sensor shield + servo, LCD keypad menu, motor shield car, Ethernet web server with a DHT22, ESP32 base with pump and servo, Sense HAT weather, ESP32-CAM stream, Pi camera motion detector, half adder), each with prebuilt firmware and a headless sim test; datasheet test for every Phase 9 part (all 24 already had one); circuit-building skill / `get_building_guide` section 3f; LCD keypad RST resets the Uno; manifest fixes for sensor shield / motor shield ground pins and the servo SIG input. The Phase 9 exit gate is one headless file, `apps/desktop/src/sim/phase9.exitGate.test.ts` (six items, all pass). 9.9 ticked (chip inspector complete). Skipped: Sense HAT live orientation (not small). **Not seen in the app; full suite, cargo and builds for Andrei.** **Next:** Mico reviews the review sheets (9.15, then tick it), then the v1.0.0 release.

2026-12-21 — Claude (Opus 5.5): **cameras 9.1–9.6 checked and ticked** on `phase-9/cameras` (merged with `phase-9/boards`; full suite, cargo, Blender and Windows build pass). Not yet seen running in the app: 3D streaming, webcam, video, Pop out, OpenCV download. **Next:** Mico reviews PRs 93/94, the cameras branch and the review sheets (9.15), then 9.16 templates, then the v1.0.0 release Mico asked for after Phase 9.

2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Cameras stage 2 (9.2, 9.4, 9.5, 9.6)** on branch `phase-9/cameras` (ADR-096): viewport pump + lockstep 3D frames, webcam / file sources, `picamera2` + OpenCV on the Pi (numpy/OpenCV downloaded on first use, asks once), Camera tab with picker / Snapshot / Pop out / view cone / Low graphics note / webcam fallback, determinism flag in test reports. Headless exit gate: a Pi 4 + Pi Camera running a Python OpenCV motion detector flags the walking person. Lint, typecheck and the touched tests pass; **WebGL / webcam / video / pop-out never run in the app, full suite and cargo for Andrei.** Boxes not ticked. **Next:** Andrei full run, then Mico looks at the Camera tab; 9.15/9.16 (templates) remain.
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Cameras stage 1 (9.1, 9.2 scene source, 9.3)** on branch `phase-9/cameras` (ADR-095): ESP32-CAM and Pi Camera v2/v3 parts with models, frame-source interface + deterministic test pattern (headless) + mailbox, JPEG encoder, ESP32 HAL camera / WiFiServer / WebServer / SD_MMC, scene renderer + pump, worker `pushCameraFrame`. Per-package checks pass; **render pump not yet hooked into the viewport, not seen in the app, full suite for Andrei.** Not ticked. **Next (stage 2): 9.4, 9.5, 9.6.**
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Raspberry Pi HATs (9.14)** on branch `phase-9/boards` (ADR-094): Sense HAT, 3-relay HAT, motor driver HAT and 40-pin breakout on the Pi 4/5 `pi_40pin` header with Blender models, I2C slave hook, ribbon mounts and Python stand-ins; 9.13 test firmware now real Zig-compiled sketches. Lint, typecheck and touched tests pass; **not seen in the app, full suite and Cargo for Andrei.** 9.14 not ticked. **Next: 9.15/9.16.**
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **ESP32 and NodeMCU base boards (9.13)** on branch `phase-9/boards` (ADR-093): `base_esp32_38`, `base_nodemcu`, `base_esp32cam_mb` as mount hosts with Blender models; the DevKit / NodeMCU mount into them; DC jack or terminal feeds the 5 V and 3.3 V rails through a multi-output regulator; unpowered base = unpowered board. Headless exit gate (12 V base, servo on a G-V-S header) passes in a session test. Lint, typecheck and the touched tests pass; **not seen in the app, full suite and Cargo for Andrei.** 9.13 not ticked. **Next: 9.14 (Pi HATs), then 9.15/9.16.**
2026-12-21 — Claude (Opus 5.5): **Bug fixes (PR 92)**: part legs can no longer share a hole with a wire end or another leg; zooming no longer saves the camera per wheel step (FPS drop). Not seen in the app yet.
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Ethernet shield (9.12)** on branch `phase-9/boards` (ADR-092): W5100 on the AVR SPI bus under the stock `Ethernet` library, wired station behind the router (DHCP, DNS, HTTP, MQTT, real-internet bridge), part + Blender model, Network panel MAC/IP. Lint, typecheck and the touched tests pass; **not seen in the app, full suite for Andrei.** 9.12 not ticked. **Next: 9.13 (base boards; regulator WIP in stash `9.13-wip`) and 9.14 (Pi HATs).**
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Mounting UI (9.17 section B) and shield visuals** on branch `phase-9/mounting`: ghost snap onto a header (orange host outline, "Release to mount"), red outline + tip on a host it does not fit (placed beside it), stack list, pins used with conflict dots and a link to Problems, Unmount, Alt-drag off, wires into the pass-through sockets, 2D outline of a mounted board. Also 3D LEDs for the 4-relay and L293D shields, LCD keypad shield key presses in 3D, and group move/align skip mounted boards. Lint, typecheck, prettier and the touched tests pass; **not seen in the app, full suite and Blender build for Andrei.** 9.10, 9.11 and 9.17 (section B) not ticked. Section C (camera) not built.
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Mounting + Arduino shields (9.10, 9.11) stage 1** on branch `phase-9/mounting` (ADR-091, merged `origin/phase-9/logic-ics`): `mount {hostId, header}` in format 2, shield pins join the host nets, `mount_part` / `unmount_part` / `add_part mountOn`, five shields with models, behaviours and fixtures, plus the `button_6x6` breadboard short fix. **No UI yet (stage 2 = mounting UI), not seen in the app, full suite for Andrei.** 9.10/9.11 not ticked.
2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua": **Logic gate ICs (9.7, 9.8) + 74HC595** on branch `phase-9/logic-ics` (ADR-090): 8 DIP parts with models, delayed digital engine around the net solver, Problems (floating input, no power, shorted outputs), Uno `shiftOut` lights 8 LEDs, half adder on a breadboard, inspector pinout with live levels ([[Phase 9 UI v1]] section A). Lint, typecheck and the touched tests pass; Andrei: full suite (1061), cargo check, Blender build and Windows debug build pass; **inspector not seen in the app yet**. 9.7/9.8 ticked.
2026-12-21 — Claude (Opus 5.5): **Phase 9 plan** extended with expansion boards (9.10–9.17, ADR-089, PR 90); Mico approved.
2026-12-21 — Claude (Opus 5.5) + Joshua/Andrei: **Read-only web viewer (8.14–8.17, ADR-088)** on branch `phase-8/web-viewer-ui`: Vue + TresJS viewer in `apps/share-page`, hosted on GitHub Pages at `/Cirku/p/?s=<slug>`. Needs repo variables SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY. Not yet checked against a real share link.
2026-12-21 — Claude (Opus 5.5): ESP32 in Espressif QEMU moved to Phase 12 (ADR-087): it can't emulate Wi-Fi, GPIO, ADC or I2C. Next Phase 8 item: Mico to pick.
2026-12-20 — Claude (Opus 5.5): **Real boards over USB done (8.8–8.13, ADR-085)**: upload + real serial (PR 78), AI read-only `read_real_serial` and a Linux e2e with a virtual serial pair (branch `phase-8/real-boards-ai`). Template fixes in PRs 79/80. Next Phase 8 item: Mico to pick (Pi full Linux, ESP32 QEMU, ...). Custom chips and Pi full Linux moved to Phase 12 (ADR-086).
2026-12-20 — Claude (Opus 5.5): **Phase 8 real-internet bridge engine** (ADR-082/083, branch `phase-8/real-network`). Not seen in the app yet.
2026-12-20 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 8 UI sections A–D** (ADR-084, branch `phase-8/real-network-ui`): Real network section + secrets in the Network panel, status bar chip, first-time prompt, shared/template banner, packet inspector badges/filter/cURL. Lint, typecheck and touched tests pass; Andrei: lint, typecheck, format, 956 tests and the Windows debug build pass. E and F were built by the engine session; the UI branch is merged into `phase-8/real-network`.
2026-12-20 — Claude (Opus 5.5): **Female header sockets on the Uno and Mega** (ADR-080, branch `feat/header-sockets`). LEDs and other male-leg parts snap into the board sockets and connect to that pin; 7.12 is done. Not seen in the app.
2026-12-20 — Claude (Opus 5.5): **Updater feed + update prompt** (ADR-079, PRs 70 and 71) so the v0.1.0 test release can be checked end to end. Next: merge both, tag `v0.1.0`, publish the draft.
2026-12-20 — Claude (Opus 5.5): **App e2e fixed** (PR 69, branch `fix/e2e`): all 6 flows pass on Windows and Linux CI. See the Handoff Log for the WebView2 browser-args gotcha.
2026-12-20 — Claude (Opus 5.5): **Sentry crash reports + Pages deploy** (ADR-078, branch `feat/sentry-and-pages`). Opt-in crash reports go to Sentry when the build has `VITE_SENTRY_DSN` (Actions secret `SENTRY_DSN`); `pages.yml` deploys `apps/site` to https://m1cko25.github.io/Cirku/. Telemetry tests, lint, typecheck pass. Mico: add the secret, set Pages source to GitHub Actions.

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 7 chunk C** (ADR-074, branch `phase-7/wiring-perf`): 7.12 slide-in + glow on target holes + sink check, status-bar CPU budget chip (7.3 partly), splash bar fed by the first-launch compiler copy, Part Builder undo covers the pins table. Lint, typecheck, touched tests pass; **Rust not compiled, not seen in the app, full suite for Andrei.** Open: female-header snapping (no part has sockets), instancing/LODs/AVR idle skipping (7.3), "Opening last project…" (no such behaviour).

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 7 chunk D: 7.1 templates (done), 7.2 onboarding (partly), 7.5 reporting + feedback (partly)**, ADR-075, branch `phase-7/templates-onboarding`. New project dialog with Smart room / Greenhouse / Parking sensor (Pi gateway) cards, one headless sim test each (prebuilt firmware in `packages/emulators/src/fixtures/templates`, rebuild with `tools/templates/build-fixtures.mjs`); first-run tour (privacy card + 5 tips), lesson side panel, Help menu; Settings → Privacy; provider-agnostic telemetry with EMPTY endpoints (nothing is sent); Send feedback opens a prefilled GitHub issue. Lint, typecheck, touched tests pass; **not seen in the app, full suite for Andrei.**

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 7 chunk E** (ADR-076, branch `phase-7/release-install`): 7.8 arduino-data as one zip unpacked on first launch + AppImage back in CI + installer sizes in run summary; 7.4 e2e (`e2e/`, CI job); 7.6 release workflow, updater config (placeholder key), NSIS uninstall hook; 7.7 `apps/site`. All four steps marked "partly" in [[Implementation Phases]]. Lint, site tests and typecheck pass; **Rust not compiled (new `bundle_archive.rs`, updater feature), CI not run, app not seen. For Andrei:** `cargo test -p cirku bundle_archive`, a Windows build, then the CI run. Mico's to-do: [[Release Setup]].

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **solderless jumpers for Straight / Bent wires** (ADR-073, branch `feat/solderless-wires`, approved by Mico): flat cable, bare silver legs into the holes, rounded right-angle bends, no Male/Female switch for them; Curved keeps Dupont ends. Lint, typecheck, touched tests pass; **not seen in the app, full suite for Andrei.**

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Jumper Wires v1 built** (ADR-072, branch `feat/jumper-wires`, [[Jumper Wires v1]] approved by Mico). Thin cable, black housings, male pin / female socket ends picked automatically with a Male/Female override in the wire inspector (optional `endA`/`endB` in the project, no migration), straight exit from the housing, orange outline instead of a thick tube, 10-colour cycling, 2D end markers, Low graphics simplification, batched drawing. Lint, typecheck and touched tests pass; **not seen in the app, full suite for Andrei.**

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 7 chunk B: 7.9 behaviour scripts live + 7.12 wiring polish (partly)**, ADR-071, branch `phase-7/wiring-scripts`. Scripts of custom parts run in the simulation in locked-down per-part-type workers (100 ms step limit, seeded, simulated clock, "Script stopped" badge), Part Builder always offers Script (Monaco + Test + pins table), `create_custom_part` takes a `script` that is test-run before save. Wiring: 12 px screen magnet, Alt = no snapping, green/amber snap chip with reason, flush pins sink 2 mm, one cached net solve per edit. Lint, typecheck and the touched tests pass (scriptHost runs the real worker source in Node threads); **not seen in the app, the blob worker in WebView2 is untried, full suite/builds for Andrei.** Not done in 7.12: 120 ms slide-in, female-header snapping. See [[Handoff Log]].

2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 7 chunk A: 7.10 splash, 7.11 logo loading, 7.13 Part Builder scroll/drag fields** (ADR-070, branch `phase-7/splash-loading-fields`; [[Phase 7 UI v1]] approved by Mico). Lint, typecheck and touched tests pass; **Rust (`commands/splash.rs`) not compiled, nothing seen in the app, full suite for Andrei.** Try-list in the 2026-12-19 [[Handoff Log]] entry. Chunk B (other worker): 7.9, 7.12.

2026-12-18 — Copilot: **fixed the failing CI format check on PR #48**. Prettier formatting only in `packages/scene/src/partVisuals.ts` and `packages/sim-core/src/circuit/netSolver.ts`. `npm run format:check`, `npm run lint`, `npm run typecheck`, and the 30 targeted tests pass; Actions should rerun on the pushed commit.

Before that:
2026-12-18 — Antigravity (Gemini 4 Neon): **input parts functionality fixed** (toggle switch, slide switch, 4-way DIP switch, 4x4 keypad, TTP223 touch sensor, and 21-key NEC IR remote + VS1838B receiver). Added solver support in `packages/sim-core/src/circuit/netSolver.ts`, through-hole pin offsets in `packages/parts/src/breadboard.ts`, `irReceiverBehaviour` in `packages/parts/src/behaviours/irReceiver.ts`, runtime plumbing across `partBridge.ts` / `simSessionCore.ts` / `simWorkerApi.ts` / `simEngine.ts` / `stores/simulation.ts`, 3D animations and direct raycast interaction in `partVisuals.ts` / `SceneRig.vue` / `CirkuViewport.vue` / `ViewportContainer.vue`, and Inspector / 2D Breadboard controls. All workspace typechecks, `eslint .`, and unit tests (`netSolver`, `sensors`, `partVisuals`, `simSessionCore`) pass; not yet tried visually in the running app.

Before that:
2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua": **output parts audit** ([[Output Parts Audit 2026-12-18]], ADR-067), branch `fix/output-parts-audit`. LEDs behind transistors/relays light, RGB LED and L298N behaviours, parts with no board work, OLED/LCD no longer upside down, NeoPixel ring (Uno) and Adafruit_SSD1306 on ESP32/ESP8266 compile and run, gear-motor shaft/pump/buzzer have 3D feedback. **Still not working:** NeoPixel on Pico and ESP, PWM on ESP32/RP2040/Pi. Lint, typecheck and touched tests pass; **not seen in the app; Rust (`esp32_hal.rs`, `compile.rs`) not compiled; full suite, builds and `cargo test --lib esp32_hal` are for Andrei.**

Before that:
2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua": **output parts fixed** (Mico's bug: 7-segment, TM1637, LCD 16x2 parallel + I2C, solenoid lock and fan did nothing), ADR-066, branch `fix/output-parts`. New behaviours for all of them plus motor_130, tt_motor, pump_mini and NPN/PNP/TIP120/MOSFET switches; LCD text, 7-segment segments, latch and spinning rotors drawn in 3D; TM1637 and an own-licence LiquidCrystal_I2C vendored. Real-sketch headless tests pass (compile offline); **not seen in the app, full suite not run (Andrei).** Details in [[Handoff Log]].

Before that:
2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua": **[[Viewport Tools v1]] built** (approved by Mico), ADR-063/064/065, branch `feat/viewport-tools`. Hand/Select/Move/Rotate/Wire bar with shortcuts, drag-box multi-select, group move/rotate as one undo, multi-select Inspector (align, distribute, group position), Delete / Ctrl+D / Ctrl+C / Ctrl+V on the whole selection, "AI" rail label. Lint, typecheck and the touched tests pass; **not tried in the app, full suite not run (Andrei).** 2D Breadboard keeps single select (Shift/Ctrl+click only). Home view is the Home key now. Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Opus 5.5), thread Claude (coordinator of the Orca bots): ran Phase 6 end to end with the new roles (Joshua codes in fresh Sonnet chats, Andrei runs the full tests); fixed the ESP8266 `-I`/`-D` compile bug and the Connect an AI dialog (text wrap; "Open file location" finds the Microsoft Store build of Claude Desktop under `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude`, and shows errors). Wrote [[Viewport Tools v1]] (Blender-style Hand/Select/Move/Rotate tools, box multi-select, "AI" rail label) on branch `plan/viewport-tools`; **Mico will review it tomorrow, do not build before Mico approves.**

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 6 step 6.8 done** (AI-made custom parts + section C), ADR-061/062, branch `phase-6/ai-parts`. Six new project-api commands (`get_part_spec_schema`, `create_custom_part`, `validate_custom_part`, `preview_custom_part`, `save_custom_part_local`, `upload_custom_part`); headless PNG preview; assistant Suggest mode takes a dropped PDF datasheet, shows a turntable preview with pin labels on the card, Apply saves to My parts (Undo removes it); upload only opens My parts, the user clicks. Eval passes headless with a scripted model (gizDuino as an Uno twin, Blink toggles L13). Not tried in the app, with the real API or a real datasheet. Next in Phase 6: 6.7 (eval via MCP). Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 6 step 6.5 done** (local MCP server + Connect an AI app dialog), ADR-060, branch `phase-6/mcp`. `cirku mcp` (same exe, stdio) relays to the running app over a loopback socket with a per-session token file; tools are the project-api commands (author `ai`, read-only by default, rate-limited compile/run); end-to-end test through the real bridge passes. Not tried with real Claude Desktop / Claude Code yet. Next in Phase 6: 6.7 (eval), 6.8 (custom parts). Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 6 steps 6.2, 6.3, 6.4, 6.6 done** (assistant, bring-your-own key), ADR-058/059, branch `phase-6/assistant`. Settings → AI (key in the OS keychain, model list, Test key) and the Assistant panel (Explain / Suggest, context chips, proposed change card, Apply as one AI undo step, ERC warnings fed back). Rust unverified (`cargo test --lib ai` for Andrei); not tried in the app or against the real API. Next in Phase 6: 6.5 (MCP + "Connect an AI"), 6.7, 6.8. Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 6 step 6.0 Uno speed done**, ADR-057, branch `phase-6/uno-speed`. Headless Phase 5 demo 0.67–0.73× → 1.2–1.3× (ESP32 alone 2.2× → ~25×, Pi 3.5× → ~6.5×; Uno ~2–3.4× unchanged, noisy). New benchmark `node tools/perf/board-speed.mjs`. Not re-measured in the running app. Waiting for Andrei's full run.

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **Phase 6 step 6.1 done (engine, no UI)**, ADR-056, branch `phase-6/project-api`. `packages/project-api`: output schemas for every command, new Inspect/Code/Run/Observe/World/Test host commands, `createCommandRunner`, change summaries, `author` in the undo history, JSON Schema export (`listCommandSchemas`), adapter `apps/desktop/src/services/projectHost.ts`, `projectStore.createRunner`. Waiting for Andrei's full run. Next in Phase 6: 6.2 (`ai-proxy`) and 6.5 (MCP) use this; assistant panel and AI settings screens wait for Mico's approval. Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua": **ESP8266 code support** (step 5.12, ADR-054) on branch `phase-5/esp8266`. NodeMCU and ESP-01 are codeable on the ESP32 HAL guest (`esp8266-hal`): NodeMCU/ESP-01 pin maps, 10-bit ADC on A0, `ESP8266WiFi.h` / `ESP8266HTTPClient.h`, Wi-Fi station, active-LOW Blink default. Headless tests pass; not yet tried in the running app. Details in [[Handoff Log]].

Before that:
2026-12-17 — Claude (Opus 5.5), Orca worker: **Zig on first use, interrupted downloads, short paths** on `phase-5/screens` (coordinator brief after Mico's PC shut down mid-download). ADR-052 updated (no longer provisional), ADR-053 new.
- **Zig (the ESP32 compiler) is downloaded on first use**, not bundled: `commands/zig_toolchain.rs` (pins from `toolchains.json`, ureq + OS TLS, HTTP Range resume, sha256, trimmed zip / tar.xz unpack, `ZIG_KEEP` moved from the prefetch script). Settings → Compilers "ESP32 compiler (Zig 0.17.1)" (`cirku:zig`, ~100 MB, Remove only). First ESP32 compile opens the download dialog. `resources/zig` dropped from the bundle; `prefetch --only=zig` is a dev tool now. The old `esp32:esp32` core shows only while installed (Remove, no Update).
- **Cut-off installs** (ADR-053): Zig staging + `.cirku-complete` stamp written last; arduino-cli cores get a `.cirku-installing-…` marker and need `platform.txt` + `boards.txt`; leftovers are uninstalled/deleted on the next check and the download is offered again. Compile checks first and opens the dialog (also on a `CORE_NOT_INSTALLED:` error from Rust). The bundled AVR copy writes its meta last.
- **Short paths on Windows:** arduino data `%LOCALAPPDATA%\Cirku\ad` (moved once from the app data folder), builds `%LOCALAPPDATA%\Cirku\b\<16 hex>`, Zig `%LOCALAPPDATA%\Cirku\zig`. Outside the app's identifier folder but in the user's own local app data; nothing system-wide.
- **Rings** fade to 20 % outside the room (imported room models' footprint).
- **Checked in the app on Mico's PC (CDP, hidden window):** one-time move of `arduino-data` (with RP2040 3.9.5 and the old ESP32 4.0.0); Run with Zig missing → dialog "about 100 MB"; download killed at 82 MB → relaunch → prompt again → resumed at 82 MB → verified, unpacked, stamped; ESP32 compiled with the downloaded Zig (47 s cold), Pico compiled (27.7 s, failed before), demo ran. Not done in the app: the core-marker cleanup (would delete Mico's installed cores; unit-tested instead) and Remove of Zig / the old ESP32 core.

## Next step
Paused 2026-12-19 after the first half of Phase 7 (Mico is short on tokens; they said "do the half of phase 7 first").
1. Mico: PRs 52, 53 and 48 (input parts) are merged; try in the app: splash and logo loader (chunk A, PR 52), Part Builder scroll/drag fields and undo, a behaviour script part (Test, Save, place, run; a `throw` shows "Script stopped"), and breadboard snapping (green/amber chip, Alt). Checklists in the 2026-12-19 [[Handoff Log]] entries.
2. Chunk C (ADR-074) did the slide-in, hole glow, splash feed and pins undo. Female header snapping done (ADR-080). Still open: 7.3 instancing / LODs / AVR idle skipping, and "Opening last project…" (the app has no reopen-last).
3. Second half of Phase 7: 7.1 templates, 7.2 onboarding (with the ADR-069 privacy card), 7.3 performance, 7.4 app e2e, 7.5 crash reports and feedback, 7.6 release pipeline, 7.7 landing page, 7.8 install budget. UI for these is in [[Phase 7 UI v1]] section F (approved 2026-12-19).
4. Known flaky: `phase3ExitGate` DHT22+PIR and SSD1306 tests can hit the 30 s timeout when the machine is busy (Andrei, 2026-12-19); raise the timeout if it repeats.
## Settled for Phase 5 (coordinator, 2026-12-17)
- Zig: first-use download (done). No CI prefetch step for it. macOS signing and Linux testing of Zig → step 7.6.
- Accepted limits for v1: `pip install` ignores version pins; `input()` gets no keyboard input on a Pi; the shell has no pipes; Outage and Publish open inline; dashboard widgets may overlap.
- Rings keep real-world ranges and fade outside the room (done).
- Uno speed is a Phase 6 start item (6.0).

## Mico's setup for the cloud project (from [[Accounts and Cloud v1]], ADR-033 to ADR-038)
- **Supabase dashboard → Authentication → URL Configuration:** add `cirku://auth-callback` to Redirect URLs.
- **GitHub OAuth app** (GitHub → Settings → Developer settings → OAuth Apps → New): homepage any Cirku URL; callback `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Authentication → Providers → GitHub, and enable it.
- **Google OAuth client** (Google Cloud Console → APIs & Services: OAuth consent screen, then Credentials → OAuth client ID → Web application): authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Providers → Google, and enable it.
- For local OAuth testing only: register `http://127.0.0.1:54321/auth/v1/callback` too and put the IDs/secrets in the git-ignored env as `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID/SECRET` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/SECRET`, then set `enabled: true` in `supabase/config.jsonc`.
- **Done 2026-12-16 (Mico: "push it to Supabase"):** all 8 migrations applied to the cloud project; Edge Functions `share` (no JWT) and `delete-account` deployed. Checked: signed-out reads of `projects` are denied; `share` answers 404 for an unknown slug.
- Host `apps/share-page/` (`npm run build -w @cirku/share-page`, any static host) and set `VITE_SHARE_BASE_URL` (e.g. `https://<host>/p/`) in the app build env; the page needs the same Supabase URL + publishable key, and the host must serve `index.html` for `/p/*`. Download buttons point at GitHub Releases latest.
- Confirm the placeholder limits in `cirku_limits()` (ADR-038).

## Plan changes
- 2026-12-19: **Real-internet IoT bridge** added as the first steps of Phase 8 (8.1–8.7, ADR-077): "Real network" switch, localhost, sensor sliders/curves, real traffic in the packet inspector, safety prompt, plant monitor example. Plan only; Phase 7 is still the current work.

## Blockers / waiting on Mico
- Cloud setup above. Limits are placeholders.
- Regulator choice to confirm: below dropout the output **follows IN − dropout** instead of switching off.
- Bench supply choices from 3.11 still open: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off.
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- ~~Script behaviours inert~~ now live (ADR-071), untried in the app.
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Known gaps (Phase 5)
- Phase 5 demo runs at 1.2–1.3× headless (ADR-057, was 0.3–0.9×); not re-measured in the app. An Uno still costs ~0.4 s wall per simulated second, so more Unos or busier sketches can drop below real time (next lever: WASM core or patched lazy timers).
- `%LOCALAPPDATA%\Cirku` (Windows toolchains) is not removed by the uninstaller yet (7.6).
- First ESP32 compile needs internet once (≈ 100 MB) and ≈ 45 s for Zig's cache.
- Changing a router's Transmit power while running moves the rings but not the running radio (next Run).
- ESP32 HAL: no `attachInterrupt`, FreeRTOS, BLE or TLS. Router has no LEDs.
- Walls weakening Wi-Fi checked headless only.

## Known gaps (Phase 4)
- Sim speed measured on the busy dev laptop only (26–31 % background); not on the UHD 620 laptop or macOS/Linux. More boards or busier sketches may drop below real time; next lever is lazy avr8js timers (ADR-040).
- To check: every board's part bridge steps every interactive part of the project (3× the part work with 3 boards), and part visuals are merged with the last board's bridge winning. Not changed (outputs had to stay identical).
- Edited custom parts are not re-uploaded automatically. Unused model files in storage are not cleaned up.
- Unlisted parts can be listed by someone who knows the owner's user id (they are readable by id by design).
- `tauri dev` registers `cirku://` to the dev build in HKCU (Windows); an installed build re-registers it.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d), sim worker 4.0a/4.0b (PR #19), accounts and cloud 4.1–4.9 (PR #20), sign-out confirmation (PR #21), storage cleanup (PR #22), Phase 5 engine (PR #27, `phase-5/engine`).
- `phase-4/sim-speed`: 4.0a sim speed (ADR-041), from `main` b9b9037 (`main` 1c6468c merged in), pushed; PR to `main` waiting for Mico.
- `phase-4/sim-remeasure` (idle re-measure note, not merged) is superseded by `phase-4/sim-speed`'s numbers.
- `phase-5/screens`: Phase 5 Stage B (screens, ADR-052) on top of `phase-5/engine`, `main` d043f9e merged in; worktree `orca/workspaces/Cirku/phase5-screens`; pushed, PR to `main` waiting for Mico.
- `phase-6/input-functions`: PR #48 input-parts functionality; formatting-only CI fix applied to `packages/scene/src/partVisuals.ts` and `packages/sim-core/src/circuit/netSolver.ts`.
