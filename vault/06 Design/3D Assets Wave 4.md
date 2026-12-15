---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: reviewed
---
# 3D Assets Wave 4

Wave 4 of the [[3D Asset Plan]] covers the rest of the 40-part list: displays, inputs, the remaining
sensors, motors and drivers, and power. These parts are needed for the Phase 7 templates (parking
sensor) and for general projects. Mico approved wave 3 on 2026-12-15 ("good, next"). Earlier waves:
[[3D Assets Wave 0]], [[3D Assets Wave 1]], [[3D Assets Wave 2]], [[3D Assets Wave 3]].

![Wave 4 review sheet](assets/wave4/wave4_review_sheet.png)

How to read the sheet (5 per row, left to right):
1. LCD, LCD with I2C backpack, 1-digit and 4-digit 7-segment, keypad.
2. Touch pad, slide switch, toggle switch, DIP switch, IR remote.
3. RC522, card, key tag, IR obstacle sensor, IR receiver.
4. MQ-135, 130 motor, TT motor with wheel, L298N, solenoid lock.
5. MB102, LM2596, 9 V battery, 2xAA holder, 18650 holder.

Previews of each part are in `06 Design/assets/wave4/`. They are rendered with every light on.

## What was built

All 25 parts pass the validator. The library now has **80 models**. One command rebuilds all of them
and exits 0.

| Part id | What | Tris | Pins | Controls / lights / sensing |
|---|---|---|---|---|
| `lcd_1602` | 16x2 character LCD, 16-pin header down | 268 | VSS…K (16) | `screen` 16x2 `char_lcd` |
| `lcd_1602_i2c` | Same LCD on a PCF8574 backpack, 4 pins out -X | 470 | GND VCC SDA SCL | `screen`, `ctrl_contrast`, `light_power` |
| `seg7_1digit` | 0.56" common cathode (5161AS pinout) | 240 | a–g, dp, COM1, COM2 | 8 segment `light_`s |
| `seg7_4digit_tm1637` | 4 digits + colon on a TM1637 module | 494 | CLK DIO VCC GND | 29 segment `light_`s |
| `keypad_4x4` | Membrane keypad, ribbon to an 8-way female housing | 356 | R1–R4, C1–C4 | 16 `ctrl_key_*` |
| `touch_ttp223` | Touch pad module | 202 | GND IO VCC | `ctrl_pad` (touch), `light_out` |
| `switch_slide` | SPDT slide switch | 72 | A COM B | `ctrl_lever` slide |
| `switch_toggle` | Mini toggle (MTS-102 style) | 200 | A COM B | `ctrl_lever` toggle ±20° |
| `dip_switch_4` | 4-way DIP | 206 | 1–8 | `ctrl_sw1..4` |
| `ir_remote_21` | 21-key NEC remote (no pins) | 330 | — | 21 `ctrl_key_*` with `nec_command`, `sense_ir_tx` |
| `rfid_rc522` | 13.56 MHz reader, antenna on the silkscreen | 434 | SDA SCK MOSI MISO IRQ GND RST VCC (3.3 V) | `sense_rfid` 5 cm |
| `rfid_card`, `rfid_tag` | Card and key fob (no pins, `uid` property) | 14 / 256 | — | — |
| `ir_obstacle` | FC-51 style, LED and photodiode looking +X | 610 | OUT GND VCC | `ctrl_sensitivity`, 2 LEDs, `sense_ir` 30 cm |
| `ir_receiver_vs1838b` | 38 kHz receiver, dome -Y | 108 | OUT GND VCC | `sense_ir` 8 m |
| `mq135` | Gas sensor module with a mesh can | 408 | VCC GND DO AO | 2 LEDs, `sense_gas` |
| `motor_130` | 130 DC motor with leads | 384 | positive, negative | `anim_shaft` (x) |
| `tt_motor` | Yellow 1:48 gearbox + 65 mm wheel | 1,004 | positive, negative | `anim_wheel` (y) |
| `l298n` | Dual H-bridge with heatsink and screw terminals | 1,334 | OUT1–4, VS, GND, V5, ENA, IN1–4, ENB | `light_power` |
| `solenoid_lock_12v` | Cabinet lock with leads | 410 | positive, negative | `anim_latch` (translate x, -10 mm) |
| `psu_mb102` | Breadboard PSU | 502 | VOUT_A, GND_A, VOUT_B, GND_B, DC_IN | `ctrl_power`, `ctrl_jumper_a/b`, `light_power` |
| `buck_lm2596` | Adjustable buck, solder pads | 506 | IN_P IN_N OUT_P OUT_N | `ctrl_vout` (multi-turn) |
| `battery_9v` | 9 V block with snap and leads | 120 | positive, negative | — |
| `battery_aa_2x` | 2xAA holder with cells | 416 | positive, negative | — |
| `battery_18650` | 18650 cell in a holder | 278 | positive, negative | — |

Every part is far under its triangle budget. Textures are 256–512 px.

## New pipeline pieces

- `MeshBuilder.decal` has two additions:
  - `uv_rect`, so many keys share one label texture (keypad and remote);
  - `facing="-z"`, for the underside of the LCD backpack.
- New helpers in `module.py`:
  - `header_down_y` (header row along Y);
  - `screw_terminal` (n-way, openings on ±X or ±Y, returns contact points);
  - `wire_leads` (loose tinned leads);
  - `pin_meta`.
- New builder files:
  - `char_displays.py`, `inputs.py`, `sensors_more.py`, `motors.py`, `power.py`.
- New materials: `M_PCB_Red`, `M_Plastic_Yellow`, `M_LED_Clear`, `M_Battery_Wrap`, `M_Aluminium`.
  `materials.blend` was rebuilt.

## Conventions added

- **7-segment:**
  - Each segment is its own `light_d<digit><seg>` mesh with props `digit` and `segment`.
  - The app lights segments by name.
- **Character LCD:**
  - The `screen` mesh has `kind: char_lcd`, `resolution: 16x2`, `char_px: 5x8`, and colours for the
    backlight and text.
- **Touch pad:**
  - `ctrl_pad` is a `press` control with zero travel and `touch: 1`.
- **Tags and remotes have no pins:**
  - Card and fob use `cirku_class: tag` and a `uid` property.
  - The remote's keys carry `nec_command`, and `properties.keys` maps each label to its code.
- **MB102:**
  - Its pins sit exactly on the breadboard power rails (`breadboard.RAIL_Y`). It plugs onto either end
    of the 830 and 400 boards.
  - The two output jumpers are `slide` controls with `positions: "5V,3.3V"`.
- **Loose wires:**
  - Motors, solenoid and batteries end in red and black leads.
  - The pins are at the tinned tips, as side pins.
- **New schema items for the Part SDK (Phase 3.1):**
  - pin types `spi` and `pwm`;
  - sense kinds `rfid`, `ir_reflect`, `ir_rx`, `ir_tx` and `gas`;
  - root classes `tag`, `driver` and `power`;
  - the `latching` and `positions` control props.

## Known gaps and things to check

- Layouts are approximate. Things to check:
  - the L298N terminal order (OUT1/OUT2 on -X, OUT3/OUT4 on +X);
  - the MB102 jumper positions.
- The LCD backpack is hidden under the LCD when seen from above. The LCD itself shows no characters
  until the app draws into `screen`.
- The TT motor's gearbox is partly hidden behind its wheel in the thumbnail.
- The keypad ribbon and 7-segment pin numbering follow common parts. They are not taken from one
  datasheet.
- Not checked in the app yet.
