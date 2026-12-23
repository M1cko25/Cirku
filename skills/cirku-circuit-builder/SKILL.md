---
name: cirku-circuit-builder
description: >-
  How to build clean, physically accurate, recognizable 3D circuits in Cirku:
  breadboard hole coordinates (2.54 mm grid), which parts seat in holes, rail
  numbering, wire ends, colour coding, custom 3D parts, and electrical + visual
  checks. Use whenever an AI connects to Cirku (MCP) to create, wire, lay out
  or fix a circuit, a breadboard layout or a custom part.
---

# Cirku Circuit Builder

Cirku is a 3D IoT simulator. Unlike a 2D schematic editor, every part has a 3D
position in metres, through-hole legs seat in a real 2.54 mm breadboard hole
grid, breadboard strips join holes electrically, and wire ends are drawn as real
Dupont jumpers. A circuit that is "electrically right" can still look like a
rat's nest, and a circuit that looks right can still be unconnected. Follow this
guide so the result looks and behaves like a clean hardware prototype.

The same text is served by the Cirku MCP server as the `get_building_guide`
tool, so any AI app connected to Cirku can read it.

## 1. Preflight and library discovery

1. Call `cirku_status` to check that Cirku is open and whether the connection is
   read-only or read-write (writes need "Read and write" in Cirku's
   *Connect an AI app* dialog).
2. Call `get_project` (and `get_scene_graph` for positions) and `list_parts` to
   see the open project and the built-in and custom parts.
3. **Never guess pin ids.** Call `get_part_datasheet(partId)` for every part
   before wiring it. Examples: `esp32_devkit_v1` uses `D4`, `D25`, `D34`, `RX2`,
   `TX2`, `3V3`, `GND_1`, `GND_2`, `VIN`, `EN`; `buck_lm2596` uses `IN_P`,
   `IN_N`, `OUT_P`, `OUT_N`; `resistor` uses `1`, `2`; `led_5mm` uses `anode`,
   `cathode`; `cap_elec_10uf` uses `positive`, `negative`.
4. Use `add_device` (not `add_part`) for programmable boards (`uno`, `nano`,
   `mega2560`, `pro_mini`, `esp32_devkit_v1`, `esp8266_nodemcu`, `esp01`,
   `pico`, `pico_w`, `pi4b`, `pi5`) so the firmware file is created and linked.
5. Group related placements or wires in one `batch` so each phase is a single
   undo step.

## 2. Breadboard coordinates

Coordinates are metres `[x, y, z]`, `y = 0` is the tabletop, rotations are
quaternions `[x, y, z, w]`. Keep breadboards at identity rotation
`[0, 0, 0, 1]`; the maths below assumes it.

### Columns (X)

Pitch is `p = 0.00254` m. For a breadboard with `N` columns placed at
`[bb_x, bb_y, bb_z]`:

```text
x(col) = bb_x + (col - (N + 1) / 2) * p
```

- `breadboard_830`: 63 columns, `x(col) = bb_x + (col - 32) * p`
- `breadboard_400`: 30 columns, `x(col) = bb_x + (col - 15.5) * p`
- `breadboard_170`: 17 columns, `x(col) = bb_x + (col - 9) * p`

### Rows (Z)

The centre trench is at `z = bb_z`. Rows `a`–`e` are on the `+Z` side, `f`–`j`
on the `-Z` side:

| row | z offset (m) | row | z offset (m) |
| --- | ------------ | --- | ------------ |
| a   | +0.01397     | f   | -0.00381     |
| b   | +0.01143     | g   | -0.00635     |
| c   | +0.00889     | h   | -0.00889     |
| d   | +0.00635     | i   | -0.01143     |
| e   | +0.00381     | j   | -0.01397     |

Holes `a`–`e` of one column are one strip; `f`–`j` of the same column are
another strip. Nothing connects across the trench.

### Rails

- `bottom_pos_n` (z +0.02159) and `bottom_neg_n` (z +0.02413) run beside row
  `a`; `top_pos_n` (z -0.02159) and `top_neg_n` (z -0.02413) beside row `j`.
- **Rail hole numbers are not column numbers.** Rails come in groups of 5 holes
  with a one-hole gap between groups. On `breadboard_830` (`n = 1..50`):

  ```text
  column(n) = n + 2 + floor((n - 1) / 5)
  ```

  So `bottom_pos_1` is beside column 3, `bottom_pos_17` beside column 22,
  `bottom_pos_25` beside column 31 and `bottom_pos_50` beside column 61.
  Columns `1, 2, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 63` have **no** rail
  hole beside them; do not plan a straight rail jumper there.
- On `breadboard_400` the rails sit half a pitch off the columns, so a rail
  jumper there is always slightly slanted. `breadboard_170` has no rails.

### Seating height and tolerance

A through-hole part seats when its position is `y = bb_y + 0.0085` (the hole
top) and each leg is within **1 mm** of a hole centre (height within 3.5 mm).
Off by more and the part floats on the board with no contacts, even though it
looks close.

## 3. Placing parts in the breadboard

These parts make electrical contact through breadboard holes. At identity
rotation all their legs lie along X (a row), spaced in whole columns:

| part | legs from -X to +X | span |
| ---- | ------------------ | ---- |
| `resistor` | `1`, `2` | 4 columns |
| `diode_1n4007` | `anode`, `cathode` | 4 columns |
| `diode_1n4148`, `zener_5v1` | `anode`, `cathode` | 3 columns |
| `buzzer_active`, `buzzer_passive` | `negative`, `positive` | 3 columns |
| `cap_elec_1000uf` | `negative`, `positive` | 2 columns |
| `cap_elec_10uf`, `cap_elec_100uf` | `negative`, `positive` | 1 column |
| `cap_ceramic_100nf` | `1`, `2` | 1 column |
| `led_5mm`, `led_3mm` | `cathode`, `anode` | 1 column |
| `ldr` | `1`, `2` | 1 column |
| `npn_2n2222`, `pnp_2n2907` | `E`, `B`, `C` | 3 neighbouring columns |
| `tip120` | `B`, `C`, `E` | 3 neighbouring columns |
| `mosfet_irlz44n` | `G`, `D`, `S` | 3 neighbouring columns |
| `regulator_7805` | `IN`, `GND`, `OUT` | 3 neighbouring columns |
| `rgb_led_cc`, `rgb_led_ca` | `red`, `common`, `green`, `blue` | 4 neighbouring columns |
| `ic_74hc00` ... `ic_74hc86`, `ic_74hc14` (DIP-14), `ic_74hc595` (DIP-16) | pins 1-7 (or 1-8) along row `e`, the rest back along row `f` | 7 (or 8) columns, **two rows**: see "ICs on a breadboard" |

Buttons, pots, switches, `dip_switch_4` and `touch_ttp223` seat too; read their
leg layout from `get_part_datasheet`. Other modules and boards do not make
contact through holes: wire their pins.

**Where to centre a part:** if the distance from its first to its last leg is
an even number of columns, centre it on a column; if odd, centre it halfway
between two columns (`+ 0.5` in the column formula). Examples: a `resistor`
at column 10 uses columns 8 and 12; a `cap_elec_10uf` at column 22.5 uses 22
and 23; a `diode_1n4148` at column 20.5 uses 19 and 22; a `npn_2n2222` at
column 30 puts `E`, `B`, `C` in 29, 30, 31.

A seated leg occupies its hole: Cirku refuses a wire end in that hole or on
that leg. Run the jumper from a free hole in the same strip instead.

### ICs on a breadboard

Logic ICs (`ic_74hc00` NAND, `ic_74hc02` NOR, `ic_74hc04` inverter,
`ic_74hc08` AND, `ic_74hc14` Schmitt inverter, `ic_74hc32` OR, `ic_74hc86`
XOR, `ic_74hc595` shift register) are DIP packages. Read the pinout, truth
table and notes from `get_part_datasheet` (`info`), and use its pin ids
(`1A`, `1B`, `1Y`, `VCC`, `GND`, ...).

- **Straddle the centre gap.** A chip has two rows of legs 7.62 mm apart, exactly
  the gap between rows `e` and `f`. Place it at `z = 0` (relative to the
  breadboard) so pins 1 to 7 (8 on the 595) land in row `e` and the rest in row
  `f`; every leg gets its own column, so no two legs of one chip are shorted.
  A chip placed beside the gap, on one side only, does not snap.
- **Pin 1 by the notch.** At identity rotation the notch is at the -X end and pin 1
  is the left leg of row `e`; counting runs left to right along row `e`, then
  back right to left along row `f`. The DIP-14 spans 7 columns: centre it on a
  column (columns `c-3` to `c+3`). The DIP-16 spans 8: centre it halfway
  between two columns (`+ 0.5`).
- **Power every chip.** VCC (pin 14, or 16 on the 74HC595) to +5 V (2 V to 6 V
  works), GND (pin 7, or 8) to ground, each from a free hole in the same strip
  (rows `a`-`d` above the gap for GND of the row-`e` side, `g`-`j` below for
  VCC). Without both, the outputs stay off and Problems says "U1 has no power".
- **Tie every unused input** to GND (or VCC): a floating input is reported in
  Problems ("input pin 2 of U1 is floating"). Inputs from a button need a
  pull-down resistor to ground, or the input floats while it is not pressed.
- **Never join two outputs** (Problems: "outputs shorted together"). A gate output
  drives about 25 mA, so an LED with a 330 ohm resistor is fine.
- The 74HC02 has its outputs on pins 1, 4, 10 and 13, unlike the other gates.
- 74HC595: SER, SRCLK, RCLK to three board pins, OE to GND, SRCLR to VCC; QA to QH
  drive the LEDs. `shiftOut(dataPin, clockPin, MSBFIRST, value)` then a pulse on
  RCLK (HIGH then LOW) shows `value` with QA as bit 0. QH' (`QHS`) feeds the next
  chip's SER.

### Resistors

- Put resistors **in** the breadboard, never off to the side on jumpers.
- A `resistor` at identity rotation spans 4 columns (legs at ±2 columns,
  ±0.00508 m). Placed at `[x(c), bb_y + 0.0085, z(row)]` its legs land in
  `row(c - 2)` and `row(c + 2)`.
- Two quarter turns that save jumpers (rotation about Y of ±90°, legs 4 rows apart): on
  `breadboard_830`, from row `a` straight into `bottom_neg` beside the same column (a pull-down), and
  from row `d` to row `f` across the centre gap (an LED resistor, with the LED on the strip behind).
- Share strips instead of adding jumpers. Voltage divider example: `R_top`
  centred at column 10 in row `d` (legs `d8`, `d12`), `R_bot` centred at column
  14 in row `e` (legs `e12`, `e16`), ADC wire into `c12`. Both resistors and
  the ADC line share column 12 with no jumper between them.

### Capacitors, LEDs and other small parts

- Put them **in** the breadboard like resistors.
- Run their jumpers from the **free holes of the same strips**, never onto the
  leg itself, so no Dupont housing covers the part. Example: capacitor over
  `c22`–`c23`, jumpers `b22` → `bottom_neg_17` (beside column 22) and `b23` →
  `bottom_pos_18` (beside column 23). Mind the polarity: `negative` is the -X
  leg.
- Never put both legs of a part in the same column strip: that shorts it.

## 3b. Shields: mount them, do not wire them

An Arduino shield (category `shields`: `shield_sensor_v5`, `shield_proto`,
`shield_lcd_keypad`, `shield_motor_l293d`, `shield_relay_4ch`, `shield_ethernet`) plugs onto the
header of an Uno or Mega. **Mount it instead of wiring each pin**: the board's
pins join the host's pins, so the circuit has one net per pin and needs no
wires.

- `add_part` with `mountOn: { "hostId": "<uno id>" }` (optional `header`,
  default `arduino_r3`), or `mount_part` for a shield already in the project.
  It snaps onto the header; moving or rotating the host carries the shield.
  `unmount_part` takes it off again (it lands beside the host).
- Mount on the Uno or Mega only. On any other board `check_circuit` reports
  "Motor shield is an Uno shield and does not fit ...".
- **Stacking:** only boards with pass-through sockets can carry another shield
  (`shield_proto`, `shield_lcd_keypad`, `shield_motor_l293d`, `shield_relay_4ch`).
  The sensor shield has none: nothing mounts on it. Wires and parts can also
  plug into a pass-through shield's own sockets.
- **Pin-conflict rule:** two shields must not use the same host pin. The LCD
  keypad uses D4-D10 and A0, the motor shield D3-D12 (servos D9, D10), the relay
  shield D4-D7, so they cannot be stacked together. `check_circuit` says "Motor
  shield and Relay shield both use D4, D5, D6, D7"; mount the other shield on a
  second board or move the load to a different shield. A 3.3 V board on a 5 V
  shield (or the reverse) is flagged too.
- Shield pins are named like the host's (`D4`, `A0`, `5V`, `GND_1`). The sensor
  shield names its G-V-S headers `Dn` (signal, the S pin), `Dn_V` (5 V) and `Dn_G`
  (ground), plus `I2C_*` and `SER_*`. Wire a sensor to `D7` / `D7_V` / `D7_G`.
- The prototype shield carries a mini breadboard (`a1` ... `j17`); parts snap
  into it like into `breadboard_170`.
- Motor shield: the motors need power on `EXT_PWR_PLUS` / `EXT_PWR_GND` (4.5 V
  or more), not from the Uno. Relay shield: `K1` is D7 ... `K4` is D4.
- Ethernet shield (`shield_ethernet`, W5100): uses D10 (chip select) and D11-D13 (SPI),
  so it conflicts with the LCD keypad and the motor shield. Write the sketch with the
  stock `Ethernet` library (`Ethernet.begin(mac)`, `EthernetClient`, `EthernetServer`,
  PubSubClient). It needs a `wifi_router` in the project: the router gives it DHCP, DNS
  and the broker/HTTP mock, so no wires and no cable part. Its pass-through headers let
  another shield stack on top (a sensor shield cannot).

## 3c. Base boards: plug the DevKit in, power the base

ESP32 and ESP8266 boards can sit in a base board (category `shields`) the same way a
shield sits on an Uno, but the **board is mounted into the base** (the base is the
host): `add_part` the DevKit with `mountOn: { "hostId": "<base id>" }`, or `mount_part`.

- `base_esp32_38`: ESP32 expansion base. Takes `esp32_devkit_v1` (the 30-pin DevKit
  sits in the middle of the 38-pin sockets; header `esp32_devkit_30`). Every GPIO has a
  G-V-S header: signal `D4`, 5 V `D4_V`, ground `D4_G` (same for `VP`, `D34`, `TX2`...).
- `base_nodemcu`: base for `esp8266_nodemcu` (header `nodemcu_30`), G-V-S for `A0`,
  `D0`-`D8`, `RX`, `TX`, `SD2`, `SD3`. Input 6-24 V.
- `base_esp32cam_mb`: USB programmer base for the ESP32-CAM (header `esp32cam_mb`,
  5 V from USB). The ESP32-CAM part itself comes with the camera parts.
- **Power the base, not the board.** The DC jack (`DC_IN` +, `GND_JACK` -) and the screw
  terminal (`TERM_VIN` +, `TERM_GND` -) are the same input (ESP32 base 6-16 V). A
  regulator makes the `5V` rail and the `3V3` rail; the mounted board takes both from the
  base (its `VIN` is the 5 V rail). A `bench_psu` at 12 V: `positive` to `DC_IN`,
  `negative` to `GND_JACK`. With no input the rails are off and the board is unpowered.
- Servos and 5 V modules go on the G-V-S headers (V is the 5 V rail), signal pin is the
  GPIO. No jumpers from the DevKit to the base: mounting joins the pins.
- A board that does not fit (an ESP32 on the NodeMCU base, a DevKit on an Uno) is
  reported by `check_circuit` as "does not fit".

## 3d. Raspberry Pi HATs: mount them on the 40-pin header

A Pi 4 B or Pi 5 hosts HATs on its `pi_40pin` header: `add_part` the HAT with
`mountOn: { "hostId": "<pi id>" }`, or `mount_part`. All HATs are category `shields`, 3.3 V logic.
A HAT on an Uno or ESP32 is "does not fit" in `check_circuit`.

- `hat_sense`: Sense HAT. 8x8 RGB matrix, 5-way joystick (click it in 3D while running),
  temperature, humidity, pressure and IMU on I2C. It follows the world temperature and
  humidity and the sensor curves. Python: `from sense_hat import SenseHat`; `SenseHat()`,
  `get_temperature/humidity/pressure`, `get_orientation`, `get_accelerometer_raw`,
  `set_pixel(s)`, `clear`, `show_message`, `show_letter`, `stick.get_events/wait_for_event`.
- `hat_relay_3ch`: 3 relays on BCM 26, 20, 21, **active low** (LOW closes). Power the load
  through COM/NO/NC like any relay module.
- `hat_motor_pca9685`: PCA9685 + TB6612 at I2C 0x60. Motors on M1/M2, one stepper. Needs a
  supply on `VM` (4.5 V or more). Python: `from adafruit_motorkit import MotorKit`;
  `kit.motor1.throttle = 0.5`, `kit.stepper1.onestep()`.
- `hat_gpio_breakout`: 40-pin breakout on a ribbon (mount flag `ribbon`). It is joined to the
  Pi pins but is not snapped to it: move it onto a breadboard, its legs (pin n and n+1 share
  a column, 7.62 mm between the rows) put e.g. GPIO17 on that column's strip.
- Python libraries on the Pi: `sense_hat`, `board`, `busio`, `adafruit_pca9685`,
  `adafruit_motor`, `adafruit_motorkit`.

## 3e. Cameras: ESP32-CAM and Raspberry Pi Camera

Three camera parts (category `sensors` / `boards`), each with a lens, a field of view and a resolution. Call
`get_part_datasheet` for pins and properties.

- `esp32_cam`: ESP32-CAM (OV2640, AI-Thinker pinout) with a flash LED and a microSD slot. It has no USB:
  mount it on `base_esp32cam_mb` (`mountOn: { "hostId": "<base id>" }`, header `esp32cam_mb`), feed the
  base input, then use `add_device` style firmware as for other ESP32 boards. Firmware: Arduino
  `esp_camera.h` (`esp_camera_init`, `esp_camera_fb_get`, `esp_camera_fb_return`, `sensor_t`), `WiFiServer`,
  `WebServer`, `SD_MMC` (virtual card, kept per run). Use the AI-Thinker pin map exactly (`PWDN 32`, `XCLK 0`,
  `SIOD 26`, `SIOC 27`, `Y9..Y2 35 34 39 36 21 19 18 5`, `VSYNC 25`, `HREF 23`, `PCLK 22`); any other
  pin map fails with `Camera probe failed with error 0x105` on UART0, as on hardware. The flash LED is GPIO4.
  Example: `examples/esp32-cam-stream` (MJPEG on `/stream`, JPEG on `/capture`, photo to SD on `/save`).
- `picam_v2` (IMX219, 62.2 deg) and `picam_v3` (IMX708, 66 deg): Raspberry Pi Camera Modules on a CSI ribbon. Mount
  them on `pi4b` or `pi5` with `mountOn` (header `pi_csi`, mount flag `ribbon`: joined to the Pi, not snapped,
  move it where the lens should look). On the Pi, Python uses `picamera2`: `Picamera2()`, `create_preview_configuration` / `create_still_configuration` / `create_video_configuration`, `configure`, `start`, `capture_array` (numpy array, `(height, width, 3)` for `RGB888` which is B,G,R in memory as in libcamera, `(height, width, 4)` for the default `XBGR8888`), `capture_file` (jpg, png, bmp), `capture_metadata`, `stop`. `import cv2` works (OpenCV 4.11 from Pyodide): frame differencing, contours, filters. numpy and opencv-python are **not bundled**: the first run that imports them asks the user to download them (about 14 MB, once). Pictures larger than 4 MP are refused and still configurations default to the sensor's middle mode, not full size. Video recording and encoders are not available.
- Properties: `fov_deg` (20..120), `resolution` (ESP32-CAM default picture size), `camera_mode` (Pi),
  `picture_source`: `scene` (default: the 3D scene seen from the lens, a walking person and the day/night light show up),
  `webcam` (the user's webcam, asked for only when picked) or `file` (an image or a looping video the user picks).
  Headless (no app) a deterministic test pattern replaces the 3D scene.
- **Determinism:** with `scene` the same seed gives the same frames. A `webcam` or `file` source is live: `run_test_suite` /
  `get_test_report` then say `deterministic: false` and list `nondeterministicSources`. Do not build a repeatable test on them.
- The user sees the picture in the Camera tab (next to Serial monitor); the view cone shows while the camera is selected.
- The Ethernet shield SD slot is not connected to the virtual SD card yet.

## 3f. Quick rules: shields, base boards, HATs, cameras and logic chips

Read this before you place any of them. The long sections above (3b-3e, "ICs on a breadboard") have the details.

1. **Mount, do not wire, when a board seats on a header.** A shield on an Uno or Mega, a DevKit in a base board, a HAT on a
   Pi 4/5 40-pin header, an ESP32-CAM on its USB base: use `add_part` with `mountOn` (or `mount_part`). Never wire those
   pins one by one: the mount already joins them, and wires would double up or fight it. Wire only what plugs into the
   board's *own* sockets: a servo on a G-V-S header, a sensor on `I2C_*`, a motor on `M1A`/`M1B`, a supply on `EXT_PWR_PLUS`.
2. **Check the pin conflicts of a stack before you build it.** Two boards on the same host must not use the same host pin
   (LCD keypad D4-D10 and A0, motor shield D3-D12, relay shield D4-D7, Ethernet shield D10-D13, Sense HAT I2C). The usual
   stack is Uno, then Ethernet shield, then sensor shield on top (the sensor shield has no pass-through, so it is always the
   last one); put the sensor on a pin the lower shield does not use (the Ethernet shield leaves D2, D3, D5-D9 free).
   `check_circuit` lists every conflict ("Motor shield and Relay shield both use D4"); fix them before you wire.
3. **Logic ICs need VCC and GND wired**, each from a free hole of the same strip, or Problems says "U1 has no power" and the
   outputs stay off. Tie every unused input to GND, and give each button input a pull-down. A half adder is a 74HC86 (sum)
   plus a 74HC08 (carry): see the "Half adder" template.
4. **The ESP32-CAM sits on its base** (`base_esp32cam_mb`, header `esp32cam_mb`): mount it, feed the base from USB or a supply,
   never wire its pins to anything. Its lens looks along the board's +Y: stand the base on its edge (quarter turn about X)
   and it looks into the room along +Z.
5. **The Pi camera goes on the CSI ribbon**: `picam_v2` / `picam_v3` with `mountOn` the Pi (header `pi_csi`). It is a ribbon
   mount: joined, not snapped, so move and rotate it to aim the lens. Do not wire it to GPIO pins.
6. **Power the base, not the board** (3c), the motor shield from `EXT_PWR_*` (3b), and put 12 V loads on a relay contact,
   not on a GPIO.
7. **Start from a template when one fits.** The New project dialog (and a project you open) has ready-made, mounted and
   wired examples for each of these: Sensor shield + servo, LCD keypad menu, Motor shield car, Ethernet web server, ESP32
   base with pump and servo, Sense HAT weather, ESP32-CAM stream, Pi camera motion detector and the half adder. Copy their
   layout instead of inventing one.

## 3g. RFID, gas and obstacle sensors

- **RC522 reader (`rfid_rc522`)** is a 3.3 V SPI module: `VCC` to `3V3`, never 5 V. Hardware SPI pins only:

  | RC522 | Uno / Nano | Mega | ESP32 DevKit | NodeMCU | Pico | Raspberry Pi |
  | --- | --- | --- | --- | --- | --- | --- |
  | SDA (SS) | D10 | D53 | D5 | D8 | GP17 | GPIO8 |
  | SCK | D13 | D52 | D18 | D5 | GP18 | GPIO11 |
  | MOSI | D11 | D51 | D23 | D7 | GP19 | GPIO10 |
  | MISO | D12 | D50 | D19 | D6 | GP16 | GPIO9 |
  | RST | D9 | D5 | D27 | D1 | GP20 | GPIO25 |

  SDA and RST can move to other pins if the sketch says so. Leave `IRQ` open. Sketches use the `MFRC522` library (included);
  Pi scripts use `mfrc522` (`SimpleMFRC522`). On 5 V boards Problems shows a level-shifter warning that does not block Run.
- **Cards** are parts without pins: `rfid_card` and `rfid_tag`. Put them more than 5 cm from the reader, or they count as
  tapped from the start. The user taps one in the app (drag it, or **Tap card** in the inspector). The `uid` property is 4 or
  7 bytes in hex ("DE AD BE EF"); each card needs its own.
- **MQ-135 (`mq135`)**: `AO` to an analog pin, `DO` (LOW above `threshold_ppm`) to a digital pin. `AO` can reach 5 V when it
  is powered from 5 V: use a divider into a 3.3 V board. It follows the smoke of a fire (section 3j) or a `gasPpm` sensor curve.
- **IR obstacle (`ir_obstacle`)**: `OUT` is LOW when a person or room object is 2 to 30 cm in front. It looks along its own +X.

## 3h. Moving objects: something for the sensors to see

- `add_moving_object` puts a `person`, `car`, `ball` or `model` (an imported file, `modelId` from `add_model`) on a path. It
  moves while the simulation runs. Only `kind` is required. `waypoints` are points of its **middle** on the floor (`y` = 0).
- **HC-SR04** and **IR obstacle** measure to the surface: a person or ball is round, a car or model is a box that reaches the
  floor. A default car is 4.2 m long, so its bumper is 2.1 m in front of its middle. The HC-SR04 looks along its own +Z in one
  straight line, up to 4 m; a small ball must pass exactly in front.
- **PIR** needs something warm that moves: person and car by default, ball and model only with `warm: true`.
- Parking test, sensor at `[0.3, 0, 0.3]` looking along +Z:
  `{ "kind": "car", "waypoints": [[0.3, 0, 4.9], [0.3, 0, 2.6]] }` drives in until the bumper is 20 cm away, then reverses
  out (0.5 m/s). For a desk-size model use `"sizeM": 0.3` and a path of a few tens of centimetres.
- Objects pass through walls and each other. `speedMps` is 0 to 20. One waypoint = stands still.

## 3i. Water: tanks, plant pots, taps, hoses and rain

- `add_water_item` adds a `tank`, `pot` or `tap` (only `kind` is required). `place_in_water` puts a part where it belongs:
  `pump_mini`, `water_level_sensor`, `turbidity_sensor` and `salinity_sensor` on the bottom of a tank, `float_switch` near the
  rim, an `ultrasonic_hcsr04` in the holder on the rim looking down, `soil_module` or `soil_probe` in a pot. Use `offset` when a
  tank holds more than one part, so they do not overlap.
- `add_hose` lays a hose. It starts at a pump, a tap, a tank (its outlet, water flows down by itself), a valve or a flow
  sensor, and ends at a tank, a pot, a valve, a flow sensor or the floor. `water_valve_12v` and `water_flow_sensor` sit in the
  line: one hose in, one hose out. **The mini pump has no inlet hose**: it moves the water of the tank it stands in.
- A `pump_mini` gives up to 100 L/h (1.7 L/min), less when the hose end is higher, and lifts 0.8 m at most. Drive it through
  a relay or a transistor with a flyback diode, like any motor. The valve is a 12 V coil: closed without power, open with
  12 V, also through a relay or MOSFET with a diode.

  | Part | Pins to the board | What it reads |
  | --- | --- | --- |
  | `water_level_sensor` | `SIG` to analog | Rises as its strip gets covered (4 cm). On the floor it is a leak alarm |
  | `float_switch` | two contacts, one to GND, one to `INPUT_PULLUP` | Closes when the water lifts it |
  | `rain_sensor` | `AO` to analog, `DO` to digital | `AO` falls when wet, `DO` is LOW when wet |
  | `water_flow_sensor` | `SIG` to an interrupt pin, 5 V | 450 pulses per litre, 1 to 30 L/min; below 1 L/min it gives none |
  | `turbidity_sensor` | `AO` to analog, `DO` to digital, 5 V | 4.2 V in clear water, falls as it gets cloudier; `DO` is LOW above the threshold |
  | `salinity_sensor` | `AO` to analog | 0 to 3.2 V for 10 to 100 mS/cm (sea water about 53) |

- On an ESP32, `attachInterrupt` is not simulated: count the flow sensor's pulses with `pulseIn` there.
- The `soil_module` differs: its `DO` is HIGH when the soil is wet. On a 3.3 V board, `AO` of a part fed from 5 V needs a divider.
- A sensor curve (`set_sensor_curve`) wins over the water, so leave it out when the water should set the reading.
- `set_rain` works while running: it fills open tanks and pots and wets rain sensors. One hour of rain takes `rainHourSec`
  simulated seconds. `trigger_event` with `kind: "water"` adds water, dirt or salt, empties a tank, or starts a leak during a
  run. `get_sensor_values` returns every level, flow and soil moisture under `water`.
- The settings of a tank or pot are the **start** values: Stop brings them back. Water has the temperature of the room, dirt
  does not settle, and nothing breaks when it gets wet.

## 3j. Fire and smoke: flame sensors, smoke alarms, sprinklers

- `add_fire_item` adds a `candle`, a `fire` (`sizeM` 0.05 to 1), a `smoke` source without flames, or a `box` that can burn.
  Only `kind` is required. `start` says when it is lit: with the run (`run`), after `delaySec` (`delay`), or by hand (`hand`).
  At most 8 things burn at once. Heat, light and smoke reach every sensor by distance.

  | Part | Pins to the board | What it reads |
  | --- | --- | --- |
  | `flame_sensor` (KY-026) | `DO` to digital, `AO` to analog | `DO` is **HIGH** when it sees a flame, `AO` falls as the flame gets stronger. It looks along its own +X, 60 degrees wide: about 1 m for a small fire, a few tens of centimetres for a candle. Walls, boxes and people hide the flame |
  | `mq2` | `AO` to analog, `DO` to digital, 5 V | `AO` rises with smoke, `DO` is **LOW** above `threshold_ppm` |
  | `mq135`, `dht11`, `dht22`, light sensors | as always | Smoke, heat and light of the fire on top of the room values |

- Smoke collects under the ceiling first and comes down later, so a smoke alarm high up reacts sooner. `set_smoke_room` sets
  the size of that room and how fast the smoke clears. Outside the room there is only the smoke near the fire.
- **Water puts fire out**: end a hose (`add_hose`) on the floor under the fire, or use `set_rain`. The mini pump puts out fires
  up to about 40 cm wide.
- **Fire spreads** to a `box` and to imported models with `burn` set (`update_model`): paper lights fastest, then fabric, then
  wood. After `burnSec` they are burnt out and do not burn again in that run. Parts, wires and people never burn.
- During a run, `trigger_event` with `kind: "fire"` and `action` `light`, `put_out` or `more_smoke` acts on one of them, and
  `get_sensor_values` returns every fire and the smoke level under `fire`. Stop brings everything back unburnt.
- A sensor curve (`set_sensor_curve`) wins over the fire. On a 3.3 V board, `AO` of a part fed from 5 V needs a divider.

## 4. Clean wiring rules

1. **Wire ends.** Cirku picks the end type: breadboard holes and the Uno / Mega
   header sockets get a `male` end, other board and module pins a `female` end.
   Loose leads (pumps, motors, batteries) get a heat-shrink sleeve and screw
   terminals a bare wire tip, whatever `endA` / `endB` say.
   That is almost always right. Override only when needed with `add_wire` or
   `update_wire` (`endA` / `endB`: `"male"`, `"female"`, or `null` for
   automatic). `connect_pins` always uses the automatic ends.
2. **Straight rail jumpers.** Run a rail jumper from the strip straight to the
   rail hole beside the same column (use the formula above), not diagonally.
   Between two holes of the same breadboard use `style: "straight"`: a flat, pre-cut jumper that lies
   on the board instead of a long loop with two housings.
3. **One wire end per hole or pin.** Track used holes before you send a
   `batch`; one occupied hole fails the whole batch.
4. **Colour coding** (`color`, hex):
   - +12 V or higher: `#dc2626` (red)
   - +5 V: `#f97316` (orange)
   - +3.3 V: `#eab308` (yellow)
   - GND: `#1e293b` (near black)
   - A distinct colour per signal group (analog, I2C, SPI, UART/RS485,
     digital/enable).
5. **Power distribution.** Bridge top and bottom GND rails, and the rails of
   several breadboards, at the ends (for example rail holes 49 and 50). On
   larger designs keep power and MCU on one breadboard and sensor interfaces on
   another.

## 5. Custom parts that are recognizable

When a component is missing from `list_parts`:

1. Call `get_part_spec_schema` first for the feature kinds and limits. Feature
   kinds: `header`, `chip` (`dip`, `soic`, `qfp`, `qfn`), `usb`, `dc_jack`,
   `button`, `led`, `crystal`, `screw_terminal`, `potentiometer`, `box`,
   `cylinder`, `label`.
2. Make the part recognizable at a glance, never a plain box with one cylinder:
   - Realistic PCB colour, `cornerRadiusMm`, corner mounting `holes`.
   - Stack `box` and `cylinder` features with `zMm` to build real silhouettes:
     - BNC connector: square metal base, silver barrel, white PTFE ring, gold
       centre pin.
     - Trimpot: the `potentiometer` feature (`style`: `screw` or `knob`), not a
       box with a cylinder.
     - Probe / sensor: cable gland, metal or dark barrel, coloured tip or
       stainless guard ring.
     - Float switch: flange, vertical stem, raised float ring, retaining clip.
     - Regulator / IC module: `chip`, heatsink tab, small SMD caps, status
       `led`s.
   - `label` features for the module name and the pinout.
3. Declare accurate `pins` with a `type` (`power`, `gnd`, `analog`, `digital`,
   `pwm`, `uart`, `i2c`, `spi`, `onewire`, `ethernet`, `terminal`, `passive`,
   `nc`) and the real `voltage`, so `check_circuit` catches mismatches such as
   5 V into a 3.3 V pin.
4. Fix every error from `create_custom_part` / `validate_custom_part`, then
   look at `preview_custom_part` (yellow dots mark the pins) before saving.
5. `save_custom_part_local(partId)` saves it to *My parts*. Saving again with
   the **same name and the same pin ids** replaces the model in place without
   breaking existing wires.

## 5b. Controls on a custom part

A `button`, `box` or `cylinder` feature is only a shape. To let the person press,
slide, type or tap something while the simulation runs, pass `controls` to
`create_custom_part`:

| Kind     | What the person does            | Value the script reads        |
| -------- | ------------------------------- | ----------------------------- |
| `button` | holds it down                   | `true` while held             |
| `switch` | flips it, it stays              | `true` / `false`              |
| `slider` | drags it (`springBack` = stick) | a number from `min` to `max`  |
| `number` | types or steps a number         | a number                      |
| `text`   | types text                      | the text                      |
| `tap`    | holds an object against it      | that object's `value`, `null` |

- `spot` is the id of the board feature people click in 3D. Without it the
  control is only in the Inspector.
- A `slider` whose `spot` is a `potentiometer` feature is an onboard
  potentiometer: a click on it opens a small slider and it turns in 3D. For a
  sensitivity or volume screw, add the feature, then the slider with that `spot`.
- **No script needed** when a button or switch only connects two pins
  (`connect_pins`), or a slider only sets a pin's voltage (`set_voltage`).
  Prefer this for keypads, joysticks, limit switches and knobs.
- Otherwise the part needs a `script`, which reads `inputs.controls.<id>`.
- A copy of a library part (`basedOn: "button_6x6"`, `"pot_rotary_10k"`,
  `"keypad_4x4"`, ...) keeps that part's own controls. Do not add them again.
- A press lasts at least 50 ms of simulated time, so sketches that poll see it.

**Keypad.** One button per key, each connecting its row pin to its column pin.
This is the first 2 × 2 corner; add the other keys the same way. A keypad has no
ground pin, so ignore that warning.

```json
{
  "name": "Mini keypad 2x2",
  "category": "input",
  "spec": {
    "body": { "widthMm": 30, "depthMm": 40, "color": "#1b1b1f", "cornerRadiusMm": 2 },
    "features": [
      { "kind": "button", "id": "key1", "xMm": -7, "yMm": -11, "sizeMm": 9 },
      { "kind": "button", "id": "key2", "xMm": 7, "yMm": -11, "sizeMm": 9 },
      { "kind": "button", "id": "key4", "xMm": -7, "yMm": 3, "sizeMm": 9 },
      { "kind": "button", "id": "key5", "xMm": 7, "yMm": 3, "sizeMm": 9 },
      { "kind": "header", "id": "j1", "xMm": 0, "yMm": 17, "cols": 4, "gender": "male", "pinIds": ["R1", "R2", "C1", "C2"] }
    ]
  },
  "pins": [
    { "id": "R1", "voltage": 5 },
    { "id": "R2", "voltage": 5 },
    { "id": "C1", "voltage": 5 },
    { "id": "C2", "voltage": 5 }
  ],
  "controls": [
    { "kind": "button", "id": "k1", "label": "1", "spot": "key1", "action": { "kind": "connect_pins", "pins": ["R1", "C1"] } },
    { "kind": "button", "id": "k2", "label": "2", "spot": "key2", "action": { "kind": "connect_pins", "pins": ["R1", "C2"] } },
    { "kind": "button", "id": "k4", "label": "4", "spot": "key4", "action": { "kind": "connect_pins", "pins": ["R2", "C1"] } },
    { "kind": "button", "id": "k5", "label": "5", "spot": "key5", "action": { "kind": "connect_pins", "pins": ["R2", "C2"] } }
  ]
}
```

**Joystick.** Two sliders that spring back to the middle, and a button to ground.

```json
{
  "name": "Joystick module",
  "category": "input",
  "spec": {
    "body": { "widthMm": 26, "depthMm": 34, "color": "#1d3f72", "cornerRadiusMm": 1.5 },
    "features": [
      { "kind": "box", "id": "base", "xMm": 0, "yMm": -4, "widthMm": 18, "depthMm": 18, "heightMm": 8, "color": "#2b2b2b" },
      { "kind": "cylinder", "id": "stick", "xMm": 0, "yMm": -4, "zMm": 8, "diameterMm": 6, "heightMm": 6, "color": "#1a1a1a" },
      { "kind": "cylinder", "id": "cap", "xMm": 0, "yMm": -4, "zMm": 14, "diameterMm": 15, "heightMm": 4, "color": "#111111" },
      { "kind": "header", "id": "j1", "xMm": 0, "yMm": 14, "cols": 5, "gender": "male", "pinIds": ["GND", "5V", "VRX", "VRY", "SW"] }
    ]
  },
  "pins": [
    { "id": "VRX", "type": "analog", "voltage": 5 },
    { "id": "VRY", "type": "analog", "voltage": 5 },
    { "id": "SW", "type": "digital", "voltage": 5 }
  ],
  "controls": [
    { "kind": "slider", "id": "x", "label": "X", "min": -100, "max": 100, "start": 0, "unit": "%", "springBack": true, "action": { "kind": "set_voltage", "pin": "VRX", "atMin": 0, "atMax": 5 } },
    { "kind": "slider", "id": "y", "label": "Y", "min": -100, "max": 100, "start": 0, "unit": "%", "springBack": true, "action": { "kind": "set_voltage", "pin": "VRY", "atMin": 0, "atMax": 5 } },
    { "kind": "button", "id": "sw", "label": "Press stick", "spot": "cap", "action": { "kind": "connect_pins", "pins": ["SW", "GND"] } }
  ]
}
```

**With a script.** A reader that raises `OUT` while a known card is on it:

```js
module.exports = {
  create() {
    return {
      step(inputs) {
        const known = inputs.controls.card === 'A1B2C3'
        return { pinDrives: { OUT: { mode: known ? 'output_high' : 'output_low' } } }
      },
      reset() {},
    }
  },
}
```

with `controls: [{ "kind": "tap", "id": "card", "label": "Card", "objects":
[{ "name": "Blue card", "value": "A1B2C3" }, { "name": "White card", "value": "FFFFFF" }] }]`.

Test the controls while it runs: `trigger_event` with `kind: "set_control"`, the
placed part's id, `control` and `value` (`holdMs` lets a button or tap go by
itself), then `read_serial` or `read_pins`.

**Screws on built-in modules.** These work before and during a run. Before it,
use `set_part_property`. During it, use `trigger_event` with
`kind: "set_potentiometer"`, the part's id, `screw` and `ratio` (0 = fully down,
1 = fully up):

| Part           | `screw`       | Property        | Range                               |
| -------------- | ------------- | --------------- | ----------------------------------- |
| `ldr_module`   | `sensitivity` | `threshold`     | 0 to 1, when `DO` switches          |
| `soil_module`  | `sensitivity` | `threshold`     | 0 to 1, when `DO` switches          |
| `pir_hcsr501`  | `sensitivity` | `range_m`       | 3 to 7 m                            |
| `pir_hcsr501`  | `delay`       | `delay_s`       | 0.3 to 300 s                        |
| `ir_obstacle`  | `sensitivity` | `range_m`       | 0.02 to 0.3 m                       |
| `mq135`        | `sensitivity` | `threshold_ppm` | 10 to 10000 ppm, when `DO` switches |
| `mq2`          | `sensitivity` | `threshold_ppm` | 10 to 10000 ppm, when `DO` switches |
| `flame_sensor` | `sensitivity` | `threshold`     | 0 to 1, when `DO` goes HIGH; higher = needs a stronger flame |
| `rain_sensor`  | `sensitivity` | `threshold`     | 0 to 1, when `DO` switches          |
| `turbidity_sensor` | `sensitivity` | `threshold_ntu` | 10 to 3000 NTU, when `DO` goes LOW |
| `buck_lm2596`  | `vout`        | `vout`          | 1.25 to 35 V                        |
| `lcd_1602_i2c` | `contrast`    | `contrast`      | 0 to 100, 50 is easy to read        |

An LM2596 starts at 5 V. Set `vout` before you wire a 3.3 V board to it.

## 6. Verify before you finish

1. `check_circuit`: fix every error and warning (target `"problems": []`).
2. `screenshot_view` and **look at the image**:
   - No overlapping or colliding parts.
   - Resistors, capacitors, LEDs and transistors sit in the breadboard; no
     Dupont housing covers a small part.
   - Rail jumpers run straight; wires are tidy.
3. For firmware: `compile`, `get_compile_errors`, `start`, then `read_serial` /
   `read_pins` to confirm it actually works.

## Common mistakes

- **Wiring a camera.** The ESP32-CAM goes on `base_esp32cam_mb` and the Pi camera on the `pi_csi` ribbon; neither takes wires.
- **Stacking shields that share a pin.** Check the pin-conflict rule (3f) before you mount the second one.
- **A logic chip with no VCC / GND wire**, or with unused inputs left open.
- **Wiring a shield pin by pin.** Mount it (`mountOn` / `mount_part`) and let the pins join the host.
- **Powering an ESP32 on a base board from its own pins.** Feed the base input (`DC_IN` / `TERM_VIN`); a mounted DevKit gets no power otherwise.
- **Assuming rail number = column number.** `bottom_pos_31` is beside column
  39, not 31. Use `column(n) = n + 2 + floor((n - 1) / 5)`.
- **Passives off the breadboard.** Wastes the board and adds jumpers.
- **A wire end on a part's leg.** Cirku refuses it, and it would hide the part
  under a Dupont housing. Use a free hole in the same strip.
- **Positions a little off.** More than 1 mm from the hole and the part has no
  contacts, though it looks seated.
- **Guessing pin ids.** `GPIO16` is `RX2` on `esp32_devkit_v1`; one bad id
  fails the whole `batch`.
- **Skipping `screenshot_view`.** `check_circuit` only checks electrical rules;
  it cannot see overlaps or swallowed parts.
