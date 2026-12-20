---
tags: [design, ui, phase-8]
status: approved by Mico 2026-12-20
updated: 2026-12-20
---
# Real Boards over USB v1 (Phase 8 steps 8.8–8.13)

Written UI description per [[Decisions]] ADR-015, for the Phase 8 item "USB serial passthrough to real boards; flash a real board from Cirku" ([[Implementation Phases]]). Mico picked it as the next Phase 8 item on 2026-12-20. No Figma calls.

**Goal:** after building and testing a project in the simulator, the user plugs in the real board, presses **Upload to board**, and the same sketch runs on the hardware. The Serial Monitor and Plotter can then read the real board instead of the simulated one.

## Boards in v1

| Board | How it is built for real | How it is flashed | First use |
|---|---|---|---|
| Arduino Uno, Nano, Mega, Pro Mini | arduino-cli + bundled AVR core (same build the simulator already runs) | avrdude from the bundled AVR core | nothing to download |
| Raspberry Pi Pico | arduino-cli + rp2040 core (already used for the sim) | arduino-cli upload (UF2) | nothing new |
| ESP32 DevKit | arduino-cli + the official `esp32:esp32` core. The sim uses the Cirku HAL build instead, so this is a **second, real build** | esptool from that core | asks once to download the ESP32 core (a few hundred MB), with a progress bar |

Raspberry Pi 4/5 boards are not flashed over USB (they run Linux). Not in v1; see section G.

## A. "Upload to board" in the toolbar
- A new button next to **Run**: USB icon + **Upload to board**, with a small dropdown arrow.
- The dropdown lists:
  - **Board to upload:** the board part in the scene (default: the selected board, else the only one). Each board in the scene has its own sketch, so the user picks which one.
  - **Port:** detected ports, refreshed every 2 s while the dropdown is open, e.g. `COM5 · Arduino Uno (detected)`, `/dev/ttyUSB0 · USB serial (CH340)`. A detected board type that doesn't match the chosen board shows a yellow note: "This port looks like an Arduino Mega, but you chose Uno."
  - **Refresh ports** and **Help: my board isn't listed** (opens the help in section D).
- With no port found, the button is grey with the tooltip "Plug in a board with a USB cable".
- Cirku remembers the last port per board part in the project's local settings (not in the `.cirku` file, since ports differ per PC).

## B. Upload flow
1. Press **Upload to board**. A confirm dialog the first time per project: "Upload *Uno-1*'s sketch to the real board on COM5? This replaces the program on the board." **Upload** / **Cancel**, with "Don't ask again for this project".
2. A progress strip in the bottom of the Code panel (where compile output shows today): **Compiling for real hardware…** → **Uploading… 63%** → **Done: uploaded to Arduino Uno on COM5** (green), with **Open Serial Monitor**.
3. If the Serial Monitor is reading that port, Cirku closes it during upload and reopens it after.
4. Errors in plain words, with the raw log behind **Show details**:
   - Port busy: "COM5 is in use by another app (Arduino IDE, a serial monitor?). Close it and try again."
   - No permission (Linux): "Cirku can't open /dev/ttyUSB0. Add yourself to the `dialout` group, then log out and in." with **Copy command**.
   - Board not answering: "The board didn't answer. Check the board type and port. For ESP32, hold BOOT while the upload starts."
   - Compile error on the real build only (ESP32): "This sketch builds in the simulator but not for the real ESP32" + the compiler errors, clickable like today.

## C. Serial Monitor and Plotter read a real board
- A **Source** dropdown at the top of the Serial Monitor: `Simulated: Uno-1`, `Simulated: ESP32-1`, …, then a divider, then `Real: COM5 (Arduino Uno)`.
- Real source shows a blue **Real board** badge, a **Baud** picker (default from the sketch's `Serial.begin`, else 9600), and **Reset board** (toggles DTR).
- The send box, line ending and timestamps work the same for both sources. The Serial Plotter follows the same Source choice.
- The Simulated sources keep working while a real port is open; Run/Stop of the simulation doesn't touch the real port.
- Unplugging the board shows "COM5 disconnected" in the monitor and the source waits for the port to come back.

## D. Settings → Hardware
- **Ports:** list of ports with the detected board, vendor/product IDs and a **Refresh** button.
- **Ask before uploading:** on by default.
- **Help** per OS: Windows (CH340/CP210x driver links from the chip makers), macOS (same), Linux (`dialout` group, udev rule for Pico).

## E. Safety and AI
- Uploading and opening real ports are **user-only**, like the Real network switch: the AI assistant and MCP clients can't upload or open a port (hidden from MCP, rejected by the runner). The AI can still read a real board's serial output when the user has a real source open in the Serial Monitor (read-only, like simulated serial).
- Only one app can hold a port: Cirku opens a port only while the Serial Monitor shows it or an upload runs, and releases it right after.

## F. Steps (proposed)
- 8.8 Port list and board detection (Rust `serialport` crate + `arduino-cli board list`), Settings → Hardware.
- 8.9 Upload for AVR and Pico (arduino-cli compile with output dir + `arduino-cli upload`), toolbar button, confirm, progress, plain errors.
- 8.10 Real serial source in the Serial Monitor and Plotter (open/read/write/DTR reset from Rust, events to the UI).
- 8.11 ESP32 real build + upload (first-use core download, esptool through arduino-cli).
- 8.12 User-only commands, MCP read-only serial access, docs and privacy note (no network use, so likely no privacy change).
- 8.13 Tests: Rust unit tests with a fake port; e2e with a virtual serial pair (Linux `socat`) in CI; Andrei tests with a real Uno on Mico's PC.

## G. Not in v1
- Mirroring real pins into the 3D scene (hardware-in-the-loop), or real sensors feeding the simulation.
- Raspberry Pi over SSH / copying Python files to a real Pi.
- ESP32 over-the-air (OTA) upload, ESP8266.
- Burning bootloaders, fuses, or using an external programmer.

## H. Backend contract (for the UI work)

Rust module `apps/desktop/src-tauri/src/commands/hardware.rs` (ADR-085). All commands are user-only (not in MCP).

- `hw_list_ports() -> HwPort[]`, from `arduino-cli board list --format json`:
  `{ address: string, label: string, protocol: 'serial' | string, vid?: string, pid?: string, detectedFqbn?: string, detectedName?: string }`
- `hw_upload({ uploadId, fqbn, source, sketchName, port }) -> HwUploadResult`. `fqbn` is the real-hardware FQBN (the Cirku ESP32 HAL FQBN maps to `esp32:esp32:esp32`). Progress events on `cirku://hw-upload`:
  `{ uploadId, phase: 'compiling' | 'uploading' | 'done' | 'error', percent?: number, message?: string }`.
  Result: `{ ok: boolean, errorKind?: 'busy' | 'permission' | 'no_answer' | 'compile' | 'core_missing' | 'no_port' | 'other', message?: string, diagnostics?: CompileDiagnostic[], log: string }`.
  `core_missing` carries the core id in `message` (e.g. `esp32:esp32`); the UI then offers the existing `install_board_core`.
- `hw_serial_open({ port, baud }) -> sessionId: string`, `hw_serial_write({ sessionId, data: string })`, `hw_serial_reset({ sessionId })` (DTR pulse), `hw_serial_close({ sessionId })`.
  Events on `cirku://hw-serial`: `{ sessionId, kind: 'data' | 'closed' | 'error', data?: string }` (`data` is UTF-8 text, lossy).
- An upload to a port that has an open serial session closes the session first and emits `closed`; the UI reopens it after `done`.
