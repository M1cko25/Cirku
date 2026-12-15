---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: reviewed
---
# 3D Assets Wave 2

Wave 2 of the [[3D Asset Plan]] covers the sensors, actuators, displays and lights that Phase 3
simulates, plus the parts the smart-room and greenhouse templates need. Mico approved wave 1 on
2026-12-15 ("good, next"). Earlier waves: [[3D Assets Wave 0]], [[3D Assets Wave 1]].

![Wave 2 review sheet](assets/wave2/wave2_review_sheet.png)

Sheet order, row by row:
1. DHT11, DHT22, bare LDR, LDR module, PIR
2. HC-SR04, soil probe, soil module, relay, servo
3. active buzzer, passive buzzer, pump, fan, OLED
4. NeoPixel single, stick, ring and strip

Per-part previews are in `06 Design/assets/wave2/`.

## What was built

All 19 pass the validator. With waves 0 and 1 that makes **47 models**, and all of them rebuild with
one command (`tools/blender/build_family.py -- all`, exit 0).

| Part id | What | Tris | Pins | Moving / lights / sensing |
|---|---|---|---|---|
| `dht11`, `dht22` | Vented case on 4 legs | 62 | VCC, DATA, NC, GND | `sense_temp` |
| `ldr` | Bare photoresistor | 118 | 1, 2 | `sense_light` |
| `ldr_module` | LM393 comparator board with an LDR | 460 | VCC, GND, DO, AO | `ctrl_sensitivity`, `light_power`, `light_do`, `sense_light` |
| `soil_module` | Comparator board plus a probe header | 406 | VCC, GND, DO, AO, probe_pos, probe_neg | `ctrl_sensitivity`, 2 LEDs |
| `soil_probe` | Fork probe, prongs down, origin at the soil line | 178 | probe_pos, probe_neg | `sense_moisture` |
| `pir_hcsr501` | Fresnel dome, 2 trim pots | 570 | VCC, OUT, GND | `ctrl_sensitivity`, `ctrl_delay`, `sense_cone` (110°, 7 m) |
| `ultrasonic_hcsr04` | Upright board, transducers face −Y | 518 | VCC, TRIG, ECHO, GND | `sense_beam` (15°, 4 m) |
| `relay_1ch` | 5 V relay, 3-way screw terminal | 448 | VCC, GND, IN, NO, COM, NC | `light_power`, `light_status` |
| `servo_sg90` | 9 g micro servo with cable and a 3-pin female plug | 634 | GND, VCC, SIG (on the plug) | `anim_horn` rotate z 0–180° |
| `buzzer_active`, `buzzer_passive` | 12 mm buzzer; the active one has a seal sticker, the passive one an open bottom | 150 / 300 | positive, negative | — |
| `pump_mini` | Submersible pump with red/black leads | 472 | positive, negative (lead ends) | — |
| `fan_5v_40mm` | 40 mm fan with red/black leads | 606 | positive, negative (lead ends) | `anim_rotor` spins on z |
| `oled_096_i2c` | 0.96" SSD1306 module | 136 | GND, VCC, SCL, SDA | `screen` 128x64 (UVs 0..1 over the active area) |
| `neopixel_single` | WS2812B on a 4-pin breakout | 158 | DIN, VCC, GND, DOUT | `light_px0` |
| `neopixel_stick_8` | 8-pixel stick, header pins down | 686 | GND, DIN, VCC, GND2 | `light_px0..7` |
| `neopixel_ring_16` | 16-pixel ring, pads on the back | 1,712 | VCC, DIN, DOUT, GND | `light_px0..15` |
| `neopixel_strip_8` | 60/m flexible strip, 8 pixels | 756 | VCC, DIN, GND (pads at −X) | `light_px0..7` |

All of these are in the "module" class (8,000-triangle budget), except the bare LDR, which is passive.
No texture is larger than 512 px.

## New pipeline pieces

- `cirku_parts/module.py` is the `module_pcb` family. It provides the flat PCB with a silkscreen decal
  (mask colour, labels, holes), down-pointing breadboard headers, side pins for screw terminals and
  lead ends, SMD LEDs, SOIC chips, passives and 3296-style trimmers as `ctrl_` controls.
- Parts are split by type: `sensors.py`, `actuators.py` and `displays.py`.
- `MeshBuilder.decal()` can now face +Z, so it also covers top labels and screens.
- `Layout.render()` now treats its pixel size as the longer side, so tall textures stay within budget.
  The validator caught the 1536 px soil-probe texture before this fix.

## Notes for the app and the Part SDK

- **New sense kind:** `moisture`. The plan's list was ultrasonic, PIR, light, IR and temp.
- **New light channel:** `rgb`. NeoPixel lights also carry an `index` extra, which is their position in
  the data chain.
- **New pin type:** `terminal`, used for the relay's screw terminals. Like `passive` and `anchor` from
  wave 0, add it to the Part SDK schema in Phase 3.1.
- **Side pins:** screw terminals, the servo plug, pump and fan leads, and strip pads use pins rotated so
  that +Z points the way the wire leaves (±X).
- **Not on the breadboard:** the servo, pump, fan, soil probe and ring. Their origin is their resting
  point (bottom centre, or the soil line for the probe).
- **Trimmer range:** trimmer controls rotate from 0 to 3600° (10 turns, multi-turn style).

## Known gaps

- The DHT cases and modules are simplified. There is no Fresnel facet detail, no ultrasonic back side
  parts, and the relay has no visible armature.
- Pin orders follow the common clone boards. Check each one against the real part when its behaviour
  is written (Phase 3.2–3.3).
- Not checked in the app yet.
