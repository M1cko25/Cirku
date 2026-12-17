---
tags: [design, ui, phase-5]
status: approved by Mico 2026-12-17 ("yup good")
updated: 2026-12-17
---
# Network and Dashboard v1 (Phase 5 screens: steps 5.1–5.11)

Written UI description per [[Decisions]] ADR-015. No Figma calls. Builds on the Phase 1–4 screens.
Engine-only work (rp2040js, ESP32 HAL, network model, MQTT broker, Pyodide runtime) has no screens of its own.

## A. Wi-Fi router part and the NETWORK rail panel (5.3, 5.4)
- New part **"Wi-Fi router"** (category Network): place it in the room like any part. Inspector: SSID,
  password, channel, on/off switch.
- Left rail gets a fourth icon **NETWORK** (antenna) under WORLD. The panel shows, top to bottom:
  - **Routers:** each router with its SSID and how many devices are connected.
  - **Devices:** each Wi-Fi board (ESP32, ESP8266, Pico W, Pi) with a status dot (connected · connecting ·
    offline), IP address and signal bars with dBm ("-58 dBm").
  - **Cirku broker:** the built-in MQTT broker (`mqtt://broker.cirku.local:1883`), always on while running.
    A **Topics** tree shows each topic with its last value, time, and a "retained" mark. A small
    **Publish…** form (topic, message, QoS, retained) sends a test message.
- **In 3D:** selecting a router shows faint range rings on the floor (strong / weak / none). While
  running, a thin dotted line joins each connected device to its router, green → yellow → red by signal.

## B. Wi-Fi in the board inspector (5.3, 5.7)
- Wi-Fi boards get a **Network** block in the inspector: router name, IP, signal (bars + dBm), packets in/out.
- A **Disconnect** switch cuts that device's link while running (a fault you can test).

## C. Packet inspector (5.5)
- New bottom panel tab **Network** next to Serial monitor and Plotter.
- A live table: time · from · to · type (MQTT / HTTP / TCP / UDP) · topic or URL · size · delay (ms).
  Filter box, type chips, **Pause** and **Clear**. Rows of failed sends are red.
- Clicking a row opens details on the right: the message as text (and hex), QoS, retained, and for
  HTTP the method, status and headers.

## D. Dashboard (5.6)
- Top bar view switch gets a fourth choice: **3D · Breadboard · Split · Dashboard**.
- The Dashboard view is a grid canvas. A left palette has four widgets: **Gauge**, **Line chart**,
  **Switch**, **Value tile**. Drag one onto the grid, resize it from its corner.
- Selecting a widget shows its settings on the right: title, **MQTT topic**, unit, min/max (gauge),
  time window (chart), and for a switch the topic it publishes to with ON/OFF messages.
- Widgets update live while running; the switch publishes when clicked. The dashboard is saved in the project.
- **Split** can show 3D on the left and the dashboard on the right.

## E. Network faults (5.7)
- In the NETWORK panel, each router has an **Outage** button: "Turn off now" or "At 00:30 for 10 s".
- Walls and objects in imported room models weaken the signal. Moving a device behind a thick wall
  shows its line go red; if it drops, the packet inspector shows "disconnected" and the device's status dot turns grey.

## F. Raspberry Pi (5.8, 5.9, 5.10, 5.11)
- Pi 4 and Pi 5 get a **Python** code tab (`main.py`, plus a small file list for the Pi's files) and a
  "Behavioural" label, like the ESP32 HAL.
- New bottom panel tab **Terminal** when a Pi is selected: a dark terminal with
  `pi@cirku-pi4:~ $`. Commands: `ls`, `cd`, `cat`, `mkdir`, `nano`-style editor, `python3`, `pip install`
  (pure-Python packages only). Each Pi has its own files, saved in the project.
- **Run** starts `main.py` on each Pi; `print()` goes to the Terminal.

## G. Pico and ESP32 HAL (5.1, 5.2)
- No new screens: they use the existing Code tab, Compile, and the "Download core" prompt from Phase 2
  (RP2040 core; the ESP32 HAL compiler is bundled with the app like arduino-cli).

## Out of scope for Phase 5
- Real hardware bridges, Bluetooth, LoRa/Zigbee, cloud MQTT brokers outside the app.

## As built (2026-12-17, branch `phase-5/screens`, ADR-052)
Checked in the real desktop app (debug build, hidden window, driven over CDP) with the demo scene
`apps/desktop/perf/phase5-demo.cirku` (written by `tools/demo/make-phase5-demo.mjs`): router, ESP32
HAL gateway, Uno and Pico on serial wires, Pi 4 with a button and a relay, dashboard.

| Screen | Screenshot |
|---|---|
| A. NETWORK panel + router inspector (SSID/password now editable) | ![[phase-5-network-panel.png]] |
| A. Range rings (strong zone filled) and signal lines, Top view, router at 0 dBm | ![[phase-5-router-rings.png]] |
| B. Network block in the ESP32 inspector, Disconnect switch | ![[phase-5-board-network-block.png]] |
| C. Packet inspector tab "Network" | ![[phase-5-packet-inspector.png]] |
| D. Dashboard live (gauge, value tile, switch ON from the Pi button, Pico line chart) | ![[phase-5-dashboard-live.png]] |
| D. Split: 3D + dashboard | ![[phase-5-split-3d-dashboard.png]] |
| E. Outage control (now for N s / at a time) | ![[phase-5-outage-control.png]] |
| E. Outage active: 0 connected, devices offline | ![[phase-5-outage-active.png]] |
| E. After the outage: WIFI rows (disconnect, join failed in red, reconnect) | ![[phase-5-outage-recovered.png]] |
| F. Pi Python tab with file list | ![[phase-5-pi-code.png]] |
| F. Terminal while running (`print()` output) | ![[phase-5-pi-terminal-running.png]] |
| F. Terminal shell when stopped (`ls`, `help`) | ![[phase-5-pi-shell.png]] |
| G. First ESP32 compile: download prompt for the ESP32 compiler (Zig, ~100 MB; ADR-052/053) | ![[phase-5-esp32-compiler-download.png]] |
| G. Settings → Compilers: ESP32 compiler entry; the old arduino-cli ESP32 core is listed only while installed (Remove only) | ![[phase-5-settings-compilers.png]] |

Differences from the text above (accepted for v1 by the coordinator, 2026-12-17):
- **Outage** and **Publish…** open inline in the panel (an expanding block), not as popovers.
- Range rings use the radio model (20 dBm: strong ≈ 12 m, weak ≈ 58 m). The camera's zoom-out limit
  (≈ 4 m across) cannot show them whole at 20 dBm; the screenshot uses 0 dBm (≈ 2.5 m / 12 m).
  Rings keep these real ranges but **fade to 20 % outside the room** (the floor footprint of the
  visible imported room models, 0.5 m soft edge); without a room model they are not faded.
  Covered by tests (`networkVisuals.test.ts`, `useNetworkOverlay.test.ts`), not screenshotted (the demo has no room model).
- Changing Transmit power while running updates the rings but not the running radio (applies on next Run).
- Dashboard widgets can overlap when dragged; no collision handling.
- The shell has no pipes or redirection beyond `echo > / >>`; `input()` gets no keyboard input;
  `pip install` ignores version pins (installs the newest pure-Python wheel).
- Walls weakening the signal (E) is covered by headless tests (`network.test.ts`), not re-checked in the app.
- ESP32 Compile needs the ESP32 compiler (Zig) downloaded once (dialog above); it is no longer in the installer.
- The demo's 4-board scene (ESP32 + Uno + Pico + Pi) runs at **0.3–0.9×** real time in the app and
  headless alike (Uno avr8js and a busy-polling ESP32 `loop()` on one sim thread); the 10-device
  real-time gate (`npm run test:perf`) measured 2.96×.
