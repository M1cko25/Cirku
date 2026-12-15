---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: reviewed
---
# 3D Assets Wave 1

Wave 1 ("blink kit", needed by Phase 2) of the [[3D Asset Plan]], built on the pipeline from
[[3D Assets Wave 0]]. Mico approved the wave 0 look on 2026-12-15 and asked for this batch.

![Wave 1 review sheet](assets/wave1/wave1_review_sheet.png)

Sheet order: rotary pot, trimmer, RGB LED; 1N4007, 1N4148; 2N2222A, 2N2907A, TIP120, logic-level
MOSFET, 7805; ceramic 100 nF, electrolytic 100 µF and 1000 µF; male and female jumper ends.
All per-part previews are in `06 Design/assets/wave1/`.

## What was built

All 19 pass the validator. Every one is a "passive" class part (budget 1,500 triangles, 256 px texture).

| Part id | What | Triangles | Pins | Controls / lights |
|---|---|---|---|---|
| `pot_rotary_10k` | 9 mm breadboard pot, metal shaft, "B10K" | 226 | 1, wiper, 3 | `ctrl_knob` rotate z 0–270° |
| `pot_trimmer_10k` | 3362-style blue trimmer, "103" | 122 | 1, wiper, 3 (triangle) | `ctrl_screw` rotate z 0–260° |
| `rgb_led_cc`, `rgb_led_ca` | 5 mm diffused RGB, legs R, COM, G, B | 596 | red, common, green, blue | `light_r`, `light_g`, `light_b` |
| `diode_1n4007` | DO-41, silver band at the cathode | 268 | anode, cathode | — |
| `diode_1n4148`, `zener_5v1` | DO-35 glass, black band | 268 | anode, cathode | — |
| `npn_2n2222`, `pnp_2n2907` | TO-92, printed number | 186 | E, B, C | — |
| `tip120`, `mosfet_irlz44n` | TO-220 with tab and hole | 158 | B, C, E / G, D, S | — |
| `regulator_7805` | TO-220 (bonus, same script) | 158 | IN, GND, OUT | — |
| `cap_ceramic_100nf` | orange disc, "104" | 162 | 1, 2 | — |
| `cap_elec_10uf`, `_100uf`, `_1000uf` | can with printed sleeve, minus stripe on −X | 296–308 | positive, negative | — |
| `wire_end_male`, `wire_end_female`, `wire_end_lead` | Dupont ends and bare lead for app-drawn wires | 20–36 | none (`mount_wire` empty) | — |

New scripts in `tools/blender/cirku_parts/`: `pot.py`, `to_package.py`, `capacitor.py`, `wire_end.py`;
`radial_led.py` gained `build_rgb`, `axial_lead.py` gained `build_diode`. `MeshBuilder` gained
`decal()` (printed labels on a face) and `wrap_uv()` (labels around a cylinder); `texture2d.py`
gained `label_texture()`. Rebuild: `blender -b --factory-startup -P tools/blender/build_family.py -- all`.

## Notes for the app

- Wire ends have no `part.json` (they are assets, not palette parts). Origin = the point placed on a
  `pin_` empty; the wire tube starts at `mount_wire` and leaves along its +Z (glTF +Y).
- Pin order is left to right seen from the printed face (−Y): TO-92 2N2222A/2N2907A = E B C,
  TIP120 = B C E, MOSFET = G D S, 7805 = IN GND OUT. Check against the real part when writing behaviours.
- Pot `angle_deg` property is the starting knob angle; the app rotates `ctrl_knob` to match.
- Part numbers printed are generic JEDEC/industry numbers, no maker logos (ADR-004).

## Known gaps

- Label decals show a faint edge on some parts (the label plate shade differs a little from the body).
- No bevels yet, same as wave 0. The glass diodes render opaque.
- Not checked in the app yet (Phase 1 has not started).
