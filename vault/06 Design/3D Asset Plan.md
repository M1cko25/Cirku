---
tags: [design, 3d, assets, parts]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: draft
---
# 3D Asset Plan

Plan for making the 3D models (GLB) of every Cirku part in Blender, with Claude's help: what to build
first, how to build each kind of part, the standard every model must meet so the app can wire and
animate it, and which parts to add to Mico's list. The step-by-step procedure is the skill
[[blender-part-asset]]. Part code and `part.json` follow [[add-part]].

## 0. Component list (40 parts)

Mico's 31 parts plus 9 must-haves from section 4, confirmed 2026-12-15 as "40 components". Board
families (rows 24, 25) count as one row each but are separate models. Wave = section 1.

| # | Part | Models | Wave |
|---|---|---|---|
| 1 | Breadboard | full 830, half 400, mini 170 | 0 |
| 2 | Button | 6×6 tactile, 12×12 with cap | 0 |
| 3 | LED | 3 mm, 5 mm, colours at runtime | 0 |
| 4 | Resistor | ¼ W axial, bands from value | 0 |
| 5 | Diodes | 1N4007, 1N4148, Zener | 1 |
| 6 | Transistor | TO-92 NPN/PNP, TO-220 (TIP120, MOSFET) | 1 |
| 7 | RGB LED | 5 mm common anode / cathode | 1 |
| 8 | Potentiometer | 10 kΩ rotary, trimmer | 1 |
| 9 | Ultrasonic sensor | HC-SR04 | 2 |
| 10 | Motion sensor | PIR HC-SR501 | 2 |
| 11 | Temperature sensor | DHT11, DHT22 (DS18B20, LM35 later) | 2 |
| 12 | RFID | RC522 + card + key tag | 4 |
| 13 | Touch sensor | TTP223 | 4 |
| 14 | Buzzer | **active** and **passive** (confirmed) | 2 |
| 15 | Soil moisture sensor | fork probe + comparator board | 2 |
| 16 | Light sensor | LDR module, bare LDR | 2 |
| 17 | OLED display | 0.96" SSD1306 I2C | 2 |
| 18 | LCD display | 16×2 + I2C backpack | 4 |
| 19 | Servo motor | SG90 | 2 |
| 20 | Relay | 1-channel 5 V module | 2 |
| 21 | Solenoid lock | 12 V | 4 |
| 22 | Power supply | MB102 breadboard PSU | 4 |
| 23 | Buck converter | LM2596 module | 4 |
| 24 | Raspberry Pi | Pico / Pico W (wave 3), Pi 4 and Pi 5 (wave 5) | 3 / 5 |
| 25 | Arduino-compatible | Uno (wave 0), Nano, Mega 2560, Pro Mini (wave 3) | 0 / 3 |
| 26 | ESP32 | DevKit V1 | 3 |
| 27 | ESP8266 | NodeMCU, ESP-01 | 3 |
| 28 | Infrared sensor | IR obstacle module FC-51 | 4 |
| 29 | Air quality sensor | MQ-135 | 4 |
| 30 | DC motor | TT gear motor + wheel, 130 motor | 4 |
| 31 | L298N H-bridge | module with heatsink | 4 |
| 32 | Jumper wires | M-M, M-F, F-F (see "Jumper wires" in section 3) | 0 |
| 33 | Capacitors | ceramic 100 nF, electrolytic 10–1000 µF | 1 |
| 34 | Batteries | 9 V + snap, AA holders, 18650 + holder | 1 |
| 35 | Switches | slide, toggle, DIP | 1 |
| 36 | NeoPixel | WS2812B single, ring, strip | 2 |
| 37 | Keypad | 4×4 membrane | 4 |
| 38 | 7-segment display | 1-digit, 4-digit TM1637 | 4 |
| 39 | IR remote + receiver | VS1838B + 21-key remote | 4 |
| 40 | Pump and fan | mini submersible pump, 5 V fan (greenhouse template) | 2 |

Anything not on this list can be made by the user's own AI: see section 7.

## 1. Build order (matches [[Implementation Phases]])

Rule: build the **generator scripts and the standard first**, then one hero board, then let families
of small parts come out of scripts in bulk. Each wave is ready a little before the phase that needs it.

| Wave | Needed by | Parts | Why now |
|---|---|---|---|
| **0 — Pipeline + pilot** | Phase 1 (1.4 load GLB, 1.8 perf check) | Shared material library, pin-header generator, export/validate script; **LED 5 mm**, **resistor**, **tactile button**, **breadboard** (full 830 + half 400), **Arduino Uno** | Phase 1 exit gate is "place an Uno, LED and button". Proves the whole pipeline (pins, interactive parts, export, budget) on 5 models before making 60. |
| **1 — Blink kit** | Phase 2 | Potentiometer, RGB LED, diodes (1N4007, 1N4148), transistors (TO-92 NPN/PNP, TO-220), jumper wire ends, capacitors | Phase 2 parts with behaviour (2.5) and the first lessons. All come from family scripts, so they are cheap once wave 0 is done. |
| **2 — Sensors and actuators** | Phase 3 (3.2, 3.3) | Temperature (DHT11/DHT22), light (LDR module), motion (PIR HC-SR501), ultrasonic (HC-SR04), soil moisture, relay module, servo (SG90), buzzers (active + passive), OLED 0.96" SSD1306 | Exactly the parts Phase 3 simulates. Also covers the smart-room and greenhouse templates. |
| **3 — Network boards** | Phase 5 | ESP32 DevKit V1, ESP8266 (NodeMCU + ESP-01), Raspberry Pi Pico / Pico W, Arduino Nano, Mega 2560, Pro Mini | Phase 5 adds ESP32 HAL and Pico. Nano/Mega/Pro Mini reuse the Uno's parts (AVR emulation already works). |
| **4 — Rest of the list** | Phase 7 templates, then library growth | LCD 16x2 (+ I2C backpack), RFID RC522 (+ card/tag), touch TTP223, IR sensor (obstacle module + IR receiver/remote), air quality MQ-135, DC motor, L298N, solenoid lock, power supply (breadboard PSU MB102, 9 V battery), buck converter LM2596 | Needed for the parking-sensor template and general projects; none block the MVP phases. |
| **5 — Linux boards** | Phase 5 (5.8–5.11) | Raspberry Pi 4, Raspberry Pi 5 | Built ([[3D Assets Wave 5]]). Run at script level in Phase 5 (Python + GPIO libraries); full Linux in QEMU in Phase 8. See note below. |

**Note on Raspberry Pi 4/5** (updated 2026-12-15, [[Decisions]] ADR-007). These are Linux computers, not
microcontrollers. They run in two tiers ([[Linux Board Simulation]]): `fidelity: behavioural` in Phase 5
(user Python with mocked RPi.GPIO / gpiozero / smbus2 in Pyodide) and `full-OS` in Phase 8 (Linux in QEMU).
The models need the full 40-pin header with `pin_` nodes, plus USB, Ethernet and HDMI ports as mount points
for later. Pico is different: it is an MCU and runs on rp2040js in Phase 5.

**Assumptions about your list** (tell me if any is wrong):
- Buzzer = **active** (beeps on DC) and **passive** (needs a tone/PWM): confirmed by Mico 2026-12-15. Same body, different sticker and behaviour.
- "motion sensor" = PIR **HC-SR501**. "light sensor" = LDR module (and a bare LDR). "touch sensor" = **TTP223**.
- "temperature sensor" = **DHT11/DHT22** first, then **DS18B20** (waterproof probe) and **LM35/TMP36** (analog).
- "infrared sensor" = two parts: **IR obstacle module** (FC-51) and **IR receiver VS1838B + remote**.
- "air quality sensor" = **MQ-135** (MQ-2 gas/smoke reuses the same model with a new label).
- "power supply" = breadboard power module **MB102** + **9 V battery with snap**; a bench supply is a UI tool, not a part.

## 2. Modelling approach per group

Four approaches, cheapest first. Claude writes and runs the Blender Python through the Blender MCP
server already connected on Mico's PC (Blender 5.1.2, checked 2026-12-15).

### A. Parametric family scripts (most parts)
One Python generator per family, with parameters, so a new variant is one line. Scripts live in the
repo at `tools/blender/cirku_parts/` (code, not vault).

| Family | Parameters | Covers |
|---|---|---|
| `axial_lead` | body length/diameter, lead pitch, body colour, band position | Resistor, diodes, (ceramic) inductors |
| `radial_led` | 3/5 mm, colour, diffused/clear, legs 2 or 4 | LED, RGB LED (common anode/cathode), IR LED, photodiode |
| `to_package` | TO-92, TO-220, pin count, label | Transistors, MOSFETs, voltage regulators (7805, LM317), TMP36/LM35 |
| `radial_can` / `disc` | diameter, height, pitch | Electrolytic and ceramic capacitors, buzzers (round body) |
| `pin_header` | male/female, rows × cols, pitch, angled | Every board and module; Dupont ends of jumper wires |
| `tact_switch` | 6×6 / 12×12, cap height/colour | Button (with press animation), keypad keys |
| `pot` | trimmer / rotary 10 mm / slide, shaft type | Potentiometer, rotary encoder |
| `dip_ic` / `qfp_ic` / `qfn_ic` | pin count, body size | Chips placed on boards and modules |
| `breadboard` | rows, rails yes/no, colour | Full 830, half 400, mini 170 |
| `module_pcb` | width, depth, corner radius, holes, header side, mask colour | The base of every breakout module (sensors, drivers, displays) |
| `seven_seg` | digits 1/4, size | 7-segment displays, LED bar graph |

**Resistor colour bands:** don't bake one model per value. The body gets a UV strip named `bands`;
the app draws the four/five bands into a small CanvasTexture from the part's `resistance` property.
Same idea for LED colour (material colour set at runtime) and board silkscreen labels on modules.

### B. Module = generated PCB + scripted top parts (sensors, drivers, displays)
Run `module_pcb` + `pin_header`, then script the few distinctive shapes on top, then Mico refines by
hand where the look matters. Examples: HC-SR04 (two transducer cylinders with mesh grille), PIR (Fresnel
dome + two trim pots), DHT22 (vented white case), soil moisture (fork PCB + comparator board), relay
(blue cube + screw terminal), L298N (heatsink fins + terminals), LM2596 (inductor + trim pot), MQ-135
(mesh cap), RC522 (antenna trace as texture), TTP223 (tiny PCB + pad), OLED/LCD (glass + bezel + `screen`
mesh), servo SG90 (body + ears + horn), DC motor (can + shaft), solenoid lock (box + slanted bolt).

### C. Hand-modelled hero boards (detailed, reviewed by Mico)
Uno, Mega, Nano, Pro Mini, ESP32 DevKit, NodeMCU, ESP-01, Pico, Pi 4, Pi 5.
1. Board outline, holes and connector positions from the **published mechanical drawings / design
   files** (Arduino boards are open hardware, CC-BY-SA; Raspberry Pi publishes mechanical drawings). Keep
   real dimensions (Uno 68.6 × 53.4 mm).
2. Place components with the family scripts (headers, DIP/QFP chips, USB, DC jack, crystals, LEDs, reset button).
3. Silkscreen and traces as a **texture** (from SVG), not geometry. Pin labels must match `part.json`.
4. **No trademarks:** no Arduino/Raspberry Pi/Espressif logos or wordmarks on our models. Use generic text
   ("UNO R3 compatible"). Names in the palette can say "Arduino Uno compatible". (Trademark rules, not copyright.)

### D. Reuse open CAD models (only when it saves real time)
- **KiCad 3D models** (`kicad-packages3D`, STEP/WRL) are exact for chip packages and connectors. Their
  licence is CC-BY-SA 4.0 with a "use in your designs" exception
  (https://www.kicad.org/libraries/license/, seen 2026-12-15). Shipping the models themselves inside
  Cirku's part library is redistribution, so it needs **attribution and the same licence on those
  derived models**. If used: keep them in `assets/third-party/kicad/` with a `CREDITS.md`, convert
  STEP → mesh, then retopologise to our budget. The KiCad MCP server on Mico's PC can export them.
- Sketchfab/GrabCAD/Thingiverse: only models with an explicit CC0/CC-BY licence, recorded in `CREDITS.md`.
  GrabCAD models often have no clear licence: avoid.
- Most small packages are faster to generate with family A than to clean up imported CAD, so D is the
  exception, not the default.

## 3. Asset standard (every GLB must pass)

The export/validate script in [[blender-part-asset]] checks all of this automatically.

**Scale and axes.** 1 Blender unit = 1 metre, real size. Model Z-up in Blender; the glTF exporter
writes Y-up. Root origin at the **seating plane centre**: for through-hole parts the point where the
body meets the breadboard (legs go below), for boards/modules the PCB underside centre. Apply all
transforms before export. (In three.js set camera `near` ≈ 0.001 m because parts are small.)

**Node names** (exported as glTF nodes; extra data as Blender custom properties → glTF `extras`):

| Prefix | What | Custom properties |
|---|---|---|
| `part_<id>` | Root empty, one per file | `cirku_part: <id>`, `cirku_version: 1` |
| `pin_<pinId>` | Empty at the **contact point** (leg tip / header hole top). +Z in Blender (→ +Y) points the way a wire leaves. `pinId` = the id in `part.json` | `pitch_mm` on header rows |
| `ctrl_<name>` | Mesh the **user** moves; origin at the pivot | `cirku_ctrl: press / rotate / slide / toggle`, `axis: x/y/z`, `min`, `max` (mm or degrees), `detents` |
| `anim_<name>` | Mesh the **simulation** moves; origin at the pivot | `cirku_anim: rotate / translate`, `axis`, `min`, `max` |
| `light_<name>` | Mesh that glows; material `M_Emit_<name>` with emission black by default | `channel: r/g/b/single` |
| `screen` | Display surface, UVs 0–1 filling the active area | `resolution: 128x64`, `kind: oled / lcd_char` |
| `sense_<name>` | Empty at the sensing origin; +Z = facing direction | `kind: ultrasonic / pir / light / ir / temp`, `fov_deg`, `range_m` |
| `col_<name>` | Optional simple box/convex mesh for picking and Rapier; hidden in the app | — |
| `mount_<name>` | Optional empty for screw holes / where the part sits on a wall | — |

Interactive examples: button cap `ctrl_cap` press 0.3 mm on −Z; potentiometer `ctrl_knob` rotate Z
0–270°; slide switch `ctrl_slider` slide 1.5 mm; servo `anim_horn` rotate Z 0–180°; DC motor
`anim_shaft` rotate Z continuous; solenoid `anim_bolt` translate; relay `light_status` + optional
`anim_armature`; LED `light_die`; RGB LED `light_r`/`light_g`/`light_b`; boards `light_power`,
`light_l13`, `light_tx`, `light_rx`; HC-SR04 `sense_beam`; PIR `sense_cone` + `ctrl_sensitivity`,
`ctrl_delay` trim pots.

**Breadboard pins:** 830 empties is too many. The breadboard GLB has corner anchors `pin_a1`, `pin_j63`,
rail anchors, and `extras.grid` (rows, columns, 2.54 mm pitch, which holes share a strip); the app
generates the hole positions and the net strips from that. Holes are a texture/normal map, not geometry.

### Jumper wires (CRUMB-like feel)
Mico wants wiring to feel like the CRUMB circuit simulator: real-looking, flexible 3D jumper wires
laid from hole to hole on the breadboard. We copy the **feel**, not CRUMB's models or code.
- **Placing:** click/tap a pin or breadboard hole, then the target. While dragging, a live preview wire
  follows the pointer and the hovered hole highlights (green = free, red = invalid). Esc cancels.
- **Shape:** generated in three.js, not a Blender mesh: a `TubeGeometry` along a curve. Board-to-board
  wires rise from each end and arc over with a natural sag (height grows with length); short breadboard
  hops lie low and flat like pre-cut jumpers. Radius ≈ 0.6 mm (22 AWG look), 8 radial segments, fewer when far.
- **Ends:** small instanced GLBs from Blender: male Dupont pin, female Dupont housing, bent bare lead
  for pre-cut jumpers. Ends sit on `pin_` empties, pointing along their +Y.
- **Editing:** drag the middle handle to bend (adds a control point), drag an end to re-plug, colour
  picker (red/black suggested for 5 V/GND), delete key.
- **Types:** M-M, M-F, F-F picked automatically from what each end plugs into (hole vs header pin).
- **Feedback:** while the sim runs, hover shows the net name and voltage; optional current-flow glow.
  The 2D wiring view ([[Implementation Phases]] 2.4) shows the same wire as a flat line.

**Materials.** PBR (Principled BSDF → glTF metallic-roughness). Shared names from
`tools/blender/materials.blend` so the app can recolour or instance them: `M_PCB_Blue`, `M_PCB_Green`,
`M_PCB_Black`, `M_PCB_Purple`, `M_Metal_Tin`, `M_Metal_Gold`, `M_Metal_Steel`, `M_Plastic_Black`,
`M_Plastic_White`, `M_Plastic_Blue`, `M_Breadboard`, `M_Glass`, `M_Rubber`. Max one texture atlas per
part (base colour + optional normal/ORM).

**Budgets** (triangles after export; the validator fails over the limit):

| Class | Triangles | Texture |
|---|---|---|
| Passive / tiny (resistor, LED, diode, cap, button, header end) | ≤ 1,500 | none or 256 |
| Module / sensor / motor / display | ≤ 8,000 | ≤ 1024 |
| Small board (Nano, Pro Mini, Pico, ESP32, NodeMCU, ESP-01) | ≤ 20,000 | ≤ 2048 |
| Large board (Uno, Mega, Pi 4/5) | ≤ 40,000 | ≤ 2048 |
| Breadboard | ≤ 6,000 | ≤ 2048 |

Stays under the 50k cap in [[add-part]] and keeps the Phase 1.8 test (50 parts at 60 fps) realistic.
Bevels: one segment on visible edges, none on hidden ones. No subdivision modifiers left on.

**Export.** glTF Binary (`.glb`), selection = the part's collection, +Y up, apply modifiers, custom
properties ON, materials ON, cameras/lights OFF, animations OFF (the app animates `ctrl_`/`anim_` nodes).
No Draco from Blender: the repo pipeline runs `gltf-transform` (dedup, weld, meshopt, texture resize,
KTX2 later), same as the import pipeline in [[Architecture#3D model import]]. Output goes to
`packages/parts/src/<category>/<id>/model.glb` plus a `thumbnail.png` (512 px) for the palette.

## 4. Components worth adding

Ranked by how often beginner/IoT projects and the three MVP templates (smart room, greenhouse,
parking sensor) need them.

**Must-have:** now rows 32–40 of the component list in section 0. Also worth adding: LiPo + TP4056
charger, USB cable (visual only, shows the board is powered).

**Strongly recommended (waves 3–4)**
- MPU6050 (accel/gyro), BME280/BMP280 (temp/humidity/pressure), DS18B20, LM35/TMP36
- Stepper 28BYJ-48 + ULN2003 driver, NEMA17 + A4988 driver
- MG996R servo (metal gear, bigger) next to the SG90
- MAX7219 8×8 LED matrix, LCD I2C backpack (PCF8574)
- DS3231 RTC, micro SD module, HC-05 Bluetooth, logic level shifter
- Voltage regulators 7805 / AMS1117 (from the `to_package` script)
- Joystick module, rotary encoder, sound sensor (KY-038), flame sensor, rain sensor, water level sensor
- HX711 + load cell, ACS712 current sensor, reed switch + magnet, limit switch
- GPS NEO-6M, LoRa SX1278 (for Phase 8 LoRa)

**Tools (not parts, but 3D props worth modelling)**
- Multimeter with probes (read voltage at any pin — great for learning)
- Phone/tablet showing the dashboard, a Wi-Fi router (access point for Phase 5.3), a person and a plant/pot for the world scenes.

## 5. Working with Claude in Blender

- **Blender MCP (already set up).** Claude runs Python in Mico's open Blender, renders a thumbnail to
  check the result, and reads the scene back. Best for: generator scripts, batch variants, fixing pin
  empties, running the validator, exporting.
- **Mico in Blender by hand.** Best for: hero boards' look, bevels, materials, anything judged by eye.
  Mico can ask "move pin_D13 1 mm left" or "make the knob taller" and Claude edits the open file.
- **Headless rebuild.** Every family script can run `blender -b -P tools/blender/build_family.py -- resistor`
  so family parts are regenerated, not hand-edited. Hand-modelled boards keep their `.blend` source in
  `assets-src/` (Git LFS) next to the GLB.
- **Per-asset loop** is the skill [[blender-part-asset]]: spec → generate/model → pins & controls →
  validate → export → thumbnail → register in `part.json` → check in the app.

## 6. Decisions for Mico to confirm

1. Units = metres at real size (already in [[add-part]]), origin at seating plane — OK?
2. No brand logos on models: **confirmed by Mico 2026-12-15** ([[Decisions]] ADR-004). Palette names may say "compatible".
3. Asset licence: our own models CC-BY 4.0 or kept proprietary? (Ties to [[Open Questions]] 2, open source vs commercial.) Any KiCad-derived models stay CC-BY-SA 4.0 either way.
4. `.blend` sources in the repo with Git LFS (recommended) or kept outside the repo?

Once confirmed, record them in [[Decisions]] with [[record-decision]].

**2026-12-15:** wave 0 started on defaults for 1, 3 and 4 (metres; licence TBD; `.blend` in the repo under `assets-src/` with Git LFS), recorded as [[Decisions]] ADR-006. Mico can still change them. Results: [[3D Assets Wave 0]].

## 7. Custom components made by the user's AI

Mico (2026-12-15): when Cirku lacks a part, e.g. a gizDuino board, the user gives their own AI the
datasheet or just asks it, and the AI builds the component. It is **saved locally**; the user chooses
whether to upload it. Recorded as [[Decisions]] ADR-005.

**Key idea: the AI writes a Part Spec, Cirku builds the model.** Users won't have Blender, so the app
needs its own model builder. The AI never has to produce raw 3D meshes.

1. **Part package** (`.cirkupart`, a zip) = `part.json` (pins, properties, fidelity) + `spec.json`
   (geometry) + optional `behaviour.ts` + optional `model.glb` + `symbol.svg` + `thumbnail.png` + `SOURCE.md`
   (datasheet name/link, which AI made it, date).
2. **`spec.json` geometry DSL** built from the same families as section 2 A, so AI-made parts match ours:
   `pcb` (size, colour, corner radius, holes), `header` (rows, cols, pitch, position, pin ids),
   `chip` (dip/qfp/qfn, body size), `usb` (micro/C/B), `dc_jack`, `button`, `led`, `crystal`, `screw_terminal`,
   `box`/`cylinder` primitives, `label` text for silkscreen. The app turns it into a mesh in a worker
   (three.js) and exports a GLB with the standard node names (`pin_`, `ctrl_`, `light_`, `screen`, `sense_`).
   So the Blender family scripts and the in-app builder must share one parameter set: write the family
   parameters once as JSON schemas in `packages/parts/src/spec/`, used by both.
3. **Behaviour without new code when possible:** `based_on` lets a part reuse an existing one. gizDuino
   is Arduino-compatible (ATmega MCU), so `based_on: "uno"` + its own pin map runs on the existing avr8js
   emulator. Simple sensors use templates (`digital_out`, `analog_out`, `i2c_register_map`, `uart_text`).
   Custom `behaviour.ts` only when needed; it runs in a sandboxed worker (no network, no DOM, time limit).
4. **Or bring a model:** the user (or their AI via Blender MCP) can supply a `model.glb`; the app opens
   the pin-placement screen (reuses [[Implementation Phases]] 3.8 model setup) to place `pin_` points.
5. **How the AI does it:** new Project API / MCP commands (Phase 6): `get_part_spec_schema`,
   `create_custom_part(spec)`, `validate_custom_part`, `preview_custom_part` (returns a thumbnail so the AI
   can check its work), `save_custom_part_local`, `upload_custom_part`. The built-in assistant uses the same commands.
6. **Validation before use:** pin ids unique, voltages set, every pin placed, triangle budget, spec within
   size limits, behaviour script passes the sandbox test. Parts get a badge: "AI-made, unverified" until
   the user marks it checked.
7. **Storage:** local first, in the app data folder `custom-parts/` (+ export/import `.cirkupart`;
   Cirku is desktop-only, ADR-008). Projects that use a custom part embed a copy so they still open elsewhere.
   **Upload is opt-in:** Supabase Storage bucket `parts` + `custom_parts` table (owner, visibility
   private / unlisted / public, version, licence, source). Public parts feed the Phase 8 community library
   and need a report button and moderation; no brand logos rule applies to uploads too.

Phase impact: 3.1 Part SDK must include `spec.json` and the in-app builder; 3.8 pin-placement screen;
4.x `parts` bucket + `custom_parts` table; 6.x the MCP commands above. Added as steps 3.9, 4.9 and 6.8
in [[Implementation Phases]].
