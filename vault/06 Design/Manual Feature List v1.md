---
tags: [design, manual, phase-10]
created: 2026-12-23
status: for Mico's review
---
# Manual feature list v1

Every feature in the released app (v1.0.2), grouped by the manual page that will explain it. Taken from the app's code and screen texts on 2026-12-23, not from the plan. Reading the code shows a feature exists; not every one was run in the app for this list.

Rule from [[Implementation Phases]] 10.3: a feature without a guide keeps Phase 10 open. **Done** = already on the website.

## 1. Start here
- Install on Windows, macOS (Apple chips) and Linux — **done**
- Blink an LED — **done**
- First-run tour (Parts, The 3D room, Wiring), restart it from Help
- Lesson "Build a smart room in 15 minutes"
- New project: blank, or one of 13 templates
- Automatic check for updates

## 2. The editor
- Top bar, left panels (Parts, Scene, World, Network), Inspector, bottom panel, status bar
- Views: 3D, Breadboard (2D), Split, Dashboard; fullscreen
- Camera: Perspective, Top, Front, Home, focus on the selection
- Tools: Hand, Select, Move, Rotate, Wire, Delete; keyboard shortcuts
- Undo and redo; Settings: Compilers, AI, Graphics, Hardware, Privacy, Account
- Graphics quality: Low, Medium, High, Auto

## 3. Placing and arranging parts
- Parts library: 105 parts, filters, search (Ctrl+K)
- Drag into the room, snap to the grid, breadboard holes and header sockets
- Select several, move as a group, align, distribute, duplicate, copy and paste
- Rename, exact position and rotation, properties, own pin labels
- Scene list: show or hide parts; lock, hide or set up models

## 4. Wiring
- Wire tool in 3D and in the 2D breadboard view, one wire per pin or hole
- Colours, male and female ends, curved, straight or bent wires, movable bends
- Net names
- Problems list: short circuits, LED without resistor or with too much current, too much voltage on a pin, two outputs fighting, chip without power, floating chip inputs, voltage mismatch on a mounted board

## 5. Code and running
- Code editor per board; error lines; more files for Raspberry Pi
- Compile on your own computer; board compilers downloaded on first use; use a ready-made `.hex`
- Built-in Arduino libraries: Servo, Stepper, LiquidCrystal, LiquidCrystal_I2C, Adafruit GFX, SSD1306 and NeoPixel, DHT, TM1637, MFRC522, Ethernet, PubSubClient
- Run, pause, step 1 ms, stop; speed 0.25× to 4×; editing is locked while running
- Serial Monitor (send, baud, line endings) and Plotter
- Live pin levels and sensor readings in the Inspector; buzzer sound
- Presses and turns while running: buttons, switches, knobs, keypad, touch, IR remote

## 6. The room (World)
- Time of day, day and night cycle, day length
- Temperature, humidity, light and soil moisture for the whole room or per zone; box and sphere zones; live graphs
- Moving objects (v1.0.4): person, car, ball or own 3D file on a drawn path; speed, size, heat, loop or back-and-forth, reverse or turn around; **Make it move** on an imported model
- Sensor sliders and curves (day and night, drying soil, noise, steps)
- RFID cards: tap, hold, or drag onto the reader

## 7. Your own 3D room or model
- Import `.glb`, `.gltf`, `.obj`, `.stl`; units, scale and direction
- Role: room, obstacle or prop
- Model setup: surface materials, zones, mount points, moving parts such as doors

## 8. Boards
- Arduino: Uno, Nano, Mega, Pro Mini (runs the compiled program)
- ESP32 DevKit, ESP32-CAM, NodeMCU, ESP-01 (behaves like the board)
- Raspberry Pi Pico and Pico W (runs the compiled program; **no Wi-Fi on Pico W**)
- Raspberry Pi 4 and 5 in Python: RPi.GPIO, gpiozero, smbus, spidev, serial, paho-mqtt, requests, picamera2, Sense HAT; terminal; `pip install` for pure Python packages

## 9. Shields, HATs and base boards
- Mount, stack and unmount; pins used and conflicts
- 6 Arduino shields, 4 Raspberry Pi boards (HATs and the 40-pin breakout), 3 base boards for ESP32, ESP32-CAM and NodeMCU

## 10. Cameras
- ESP32-CAM, Pi Camera 2 and 3
- Picture from the 3D room, your webcam, or an image or video file
- Camera tab: live picture, snapshot, pop-out window
- OpenCV on the Raspberry Pi (downloaded on first use)

## 11. Network and MQTT
- Wi-Fi router, signal strength by distance and walls, IP and MAC addresses
- Built-in MQTT broker: topics, publish by hand, retained messages, QoS
- Packet list: filter, details, copy as cURL
- Break things on purpose: disconnect a device, turn the router off, schedule an outage

## 12. Dashboard
- Gauge, line chart, switch and value tile, connected to MQTT topics

## 13. Real network
- Off until you turn it on; choose per address whether calls are real or mock; permission prompt
- Reach your own app on `localhost` or your home network
- Secrets kept in the computer's keychain

## 14. Real boards over USB
- Find boards, upload the sketch, serial from the real board in the Serial Monitor and Plotter

## 15. Make your own part
- Part Builder: build a board, use your own `.glb`, copy an existing part, or import a `.cirkupart`
- Pins, holes, headers, chips, labels
- Behaviour: copy a part, use a template, or write a script and test it
- Controls: button, switch, slider, number, text, tap an object; potentiometers on the board
- Edit, duplicate, export, upload (private, unlisted or public)

## 16. AI
- Assistant with your own Anthropic key: Explain and Suggest, datasheet PDF, accept or discard changes, undo
- Connect Claude Desktop, Claude Code or another MCP app: read only, or read and write
- AI-made custom parts

## 17. Save, cloud and sharing
- `.cirku` files, recent files, autosave and crash recovery — no account needed
- Sign in (GitHub, Google, email link), cloud copy, conflicts, version history
- Share link, open in the browser without Cirku, Remix, switch the link off
- Delete account

## 18. Help
- Limitations — **done**
- Troubleshooting, FAQ, privacy (crash reports and usage stats are off until turned on), feedback, diagnostics

## 19. Reference
- Parts: one page each — **done** (81 parts still need a description)
- Tutorials: one page per template — started (wiring and code explained are missing)

## Differences found while making this list
- The app's Network panel names Pico W as a Wi-Fi board, but Pico W has no Wi-Fi in the simulation (the sketch runs on the plain Pico variant). The website's Limitations page does not say this yet; add it with the next manual pages.

Related: [[Website and Manual v1]]
