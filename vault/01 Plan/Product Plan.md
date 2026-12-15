---
tags: [plan, product]
updated: 2026-12-15
status: approved (stack changed to Vue + Supabase on 2026-12-14; desktop-only on 2026-12-15, ADR-008)
---
# Product Plan

## Vision
Cirku lets an engineer build and run a **whole IoT system in a 3D space** before buying any hardware:
devices running real firmware, sensors reacting to a simulated room or field, a network with latency
and dropouts, an MQTT broker, and a cloud dashboard, all in one scene.

**For:** computer engineering students and teachers, IoT hobbyists, small hardware teams proving an
idea (smart greenhouse, factory line monitor, home automation) before ordering parts.

## Platform: desktop app only
Cirku is a **desktop app for Windows, macOS and Linux** (Tauri 2). There is no web version
([[Decisions]] ADR-008, decided by Mico 2026-12-15). What this gives us:
- **Local compile.** Arduino, Pico and ESP code compiles on the user's PC with a bundled toolchain; no cloud compile service to build or pay for.
- **Real Linux boards.** Raspberry Pi 4/5 run Python at script level first, and full Linux in QEMU later ([[Decisions]] ADR-007, [[Linux Board Simulation]]).
- **More power, fewer limits.** Native files, USB serial to real boards, local MCP for outside AIs, no browser memory caps, works offline after setup.
- **One target to test.**

What it costs: students on Chromebooks or locked-down school PCs can't install it, there is a download
step before anyone tries it, and the person opening a shared project needs the app too. Supabase still
handles accounts, cloud saves and sharing. A **read-only web viewer** for shared projects is kept as a
later idea (Phase 8).

## Open source
Cirku is **open source**, developed in a public GitHub repo ([[Decisions]] ADR-010, decided by Mico 2026-12-15).
The code is licensed GPL-3.0-or-later ([[Decisions]] ADR-014); the 3D model licence is still open ([[Open Questions]] 2).

## Why it is different
Existing tools each cover one layer (see [[Competitors]]). Wokwi is the closest: real firmware and
ESP32 WiFi/MQTT, but mostly one board on a 2D canvas. Cirku should not compete on single-board
accuracy; it wins on **the scene**:

1. **System-level, not board-level.** Many nodes (ESP32, Pico, Uno, a Pi gateway), the network between them, a broker, and cloud services. Watch a packet leave a sensor and land on a dashboard.
2. **A physical world.** Sensors read a simulated environment (temperature, light, motion, distance, humidity, soil moisture). Walking a 3D person through a room trips the PIR.
3. **Your own 3D models.** Import glTF/GLB, OBJ, FBX, STL; mount devices on them; mark wall materials.
4. **AI-native.** Built-in assistant, plus a local MCP server and API so any outside AI can build and run projects.

## Feature areas
1. **3D scene editor** — drag devices/props, snap to surfaces, linked 2D wiring view, camera presets, replay timeline.
2. **Device and part library** — Uno, Nano, Mega, ESP32, Pico, Raspberry Pi 4/5 (later STM32); 40-part library ([[3D Asset Plan]]); a part SDK (JSON definition + TS/WASM behaviour).
3. **Firmware and code** — Monaco editor for Arduino C++, MicroPython and Pi Python; **local compile** through a bundled toolchain; upload .hex/.bin/.uf2; serial monitor, plotter, logic analyzer; Pi terminal.
4. **Network and cloud layer** — simulated WiFi (later BLE, LoRa) with latency/loss/range from 3D distance and walls; built-in MQTT broker; HTTP endpoints; dashboard builder; bridge to real brokers.
5. **Environment simulation** — zones with fields, agents (walking person, door), day/night, scenario scripts, fast-forward.
6. **AI guidance and control** — assistant (Explain / Suggest / Build modes) and local MCP + API on one shared Project API.

Around the core: cloud save and share links (Supabase), templates and lessons, version history,
bill of materials and wiring diagram export.

## MVP (end of Phase 7 in [[Implementation Phases]])
One complete IoT story end to end, as **signed desktop installers for Windows, macOS and Linux**:
- 3D editor with orbit camera, snapping, linked 2D wiring view
- Boards: Arduino Uno (avr8js), Raspberry Pi Pico (rp2040js), ESP32 in high-level HAL mode, Raspberry Pi 4/5 at **script level** (Python with RPi.GPIO / gpiozero / smbus mocked onto the simulated pins)
- Parts from the 40-part library; behaviour first for LED, button, potentiometer, DHT22, PIR, HC-SR04, LDR, relay, servo, buzzer, OLED, soil moisture, NeoPixel
- **Local compile** for Arduino C++ (bundled arduino-cli); serial monitor
- Simulated WiFi with latency/loss; built-in MQTT broker; dashboard with 4 widget types
- Environment: temperature, light, motion; one walking-person agent; day/night
- Import GLB, OBJ, STL with mount points and wall materials
- AI assistant in Explain and Suggest modes; local MCP server (Inspect, Build, Run, Observe)
- Supabase accounts, cloud save, share link (opens in the app), 3 templates (smart room, greenhouse, parking sensor)
- Works offline after first setup (accounts, cloud save and the hosted assistant need a connection)

**Out of MVP on purpose:** full Linux on Pi boards in QEMU, cycle-accurate ESP32 (QEMU), BLE/LoRa,
SPICE analog, live collaboration, marketplace, CAD/STEP import, read-only web viewer.

## Success measures
- A new user goes from download to a running smart-room template in under 20 minutes (install included).
- A 10-device scene runs at real time on a mid-range laptop.
- An outside AI builds a working project from a one-paragraph prompt through MCP.

## Risks (short)
| Risk | Mitigation |
|---|---|
| Scope too big | Strict MVP list, HAL-mode ESP32 and script-level Pi first, reuse open-source emulators |
| Reach: no Chromebooks or locked school PCs; download step | Small installer, portable build where possible, share links that land on a download page, read-only web viewer later |
| Installer size and toolchain downloads (arduino-cli cores, Pyodide) | AVR core (Uno, Nano, Mega) bundled so the first compile works offline (ADR-009); ESP32/Pico cores download on first use |
| Code signing and OS warnings (SmartScreen, Gatekeeper) | Budget for Windows and Apple signing certificates before 7.6 |
| ESP32 and Pi emulation hard, QEMU is GPL | HAL / script level first; QEMU as a separate sidecar process later; legal check |
| Performance (many MCUs + 3D) | One worker per MCU, time slices, idle skipping, LODs, device budget |
| Tauri webview differences (WebView2 vs WebKit) | Test matrix from the first desktop build (0.9) |
| Wokwi adds 3D/system sim | Lean into environments, multi-device, Linux boards, imported models, education |
| AI makes unsafe circuits | Electrical rule checks on every AI change, diff review, undo |
| AI cost | Per-plan credits, small models for simple tasks, bring-your-own-key |
| Malicious/huge model uploads | Sandboxed parsing, size caps, optimisation |

See [[Open Questions]] for the decisions still pending.
