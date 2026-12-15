---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: reviewed
---
# 3D Assets Wave 0

Result of wave 0 of the [[3D Asset Plan]]: the Blender pipeline (scripts, export standard, validator)
and the first 9 part models, for Mico to review. Procedure: [[blender-part-asset]].

![Wave 0 review sheet](assets/wave0/wave0_review_sheet.png)

## What was built

All 9 models pass the validator (budgets, pins, naming). Built headless with Blender 5.3.0 on Mico's PC.

| Part id | Model | Triangles (budget) | Pins | Interactive / lights |
|---|---|---|---|---|
| `led_5mm` | 5 mm LED, cathode flat | 464 (1,500) | anode, cathode | `light_die` |
| `led_3mm` | 3 mm LED | 464 (1,500) | anode, cathode | `light_die` |
| `resistor` | ¼ W axial, leads bent 4 holes apart (10.16 mm) | 396 (1,500) | 1, 2 | `bands` UV strip, default 1 kΩ |
| `button_6x6` | 6×6 tactile, legs on the 2.54 grid, straddles the channel | 308 (1,500) | 1–4 (1-2 and 3-4 always joined) | `ctrl_cap` press 0.3 mm |
| `button_12x12` | 12×12 tactile with blue cap | 416 (1,500) | 1–4 | `ctrl_cap` |
| `breadboard_830` | full size, 63 columns, 4 rails | 36 (6,000), 2048 px texture | anchors + `grid` extras | — |
| `breadboard_400` | half size, 30 columns | 36 (6,000), 1024 px | anchors + `grid` | — |
| `breadboard_170` | mini, 17 columns, no rails | 36 (6,000), 1024 px | anchors + `grid` | — |
| `uno` | Uno R3-compatible, no logos, "UNO R3 compatible" silkscreen | 1,246 (40,000), 2048 px | 38 (D0–D13, A0–A5, power, ICSP) | `ctrl_reset`, `light_power`, `light_l13`, `light_tx`, `light_rx` |

Per-part previews (LEDs lit for review; the shipped models are dark until the simulation drives them)
are in `06 Design/assets/wave0/`.

## Where things are

- Scripts: `tools/blender/` (see its `README.md`). One command rebuilds everything:
  `blender -b --factory-startup -P tools/blender/build_family.py -- all`
- Models for the app: `packages/parts/src/<category>/<id>/model.glb` + `thumbnail.png` + `part.json`
  (pins generated from the model script; other fields kept when edited by hand).
- Source `.blend` files: `assets-src/<category>/<id>.blend`, textures in `assets-src/textures/`,
  Git LFS rules in `assets-src/.gitattributes`. Build results: `assets-src/build_report.json`.
- Shared materials: `tools/blender/materials.blend` (generated from `cirku_parts/materials.py`).

## Defaults chosen (easy to change, see [[Decisions]] ADR-006)

1. Units: metres at real size, 1 Blender unit = 1 m, origin at the seating plane.
2. Source `.blend` files live in the repo under `assets-src/` with Git LFS.
3. Asset licence: **TBD**, waits on [[Open Questions]] 2 (open source vs commercial).

## Known gaps and things to check

- **Uno layout is approximate.** Headers follow the usual shield grid (top 10-pin from 0.74", D7/D8
  0.16" gap, power from 1.1", analog from 2.0"), and other parts are placed by eye. Check against the
  official open-hardware drawing before marking it reviewed. The PCB is a plain rectangle (real board
  has a shaped edge) and no traces are modelled beyond a few decorative lines.
- Edges have no bevels yet (looks blocky up close). Bevels on visible edges fit the budgets easily.
- `ctrl_` `axis` values are in Blender's frame (z = up); the app must map z → glTF y. Written in the
  pipeline README.
- Pin type `passive` (LED, resistor, button) and `anchor` (breadboard) are not in the [[add-part]] type
  list yet; add them when the Part SDK schema is written (Phase 3.1).
- Jumper wire end pieces were added in [[3D Assets Wave 1]]. Not done yet: the
  `gltf-transform` meshopt step (needs the npm workspace from Phase 0).
- The repo does not exist yet (Phase 0.1), so nothing is committed.
