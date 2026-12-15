---
tags: [design, ui, phase-1]
status: approved by Mico 2026-12-15 ("good for me")
updated: 2026-12-15
---
# Part Inspector v1 (step 1.7)

Written UI description, **approved by Mico on 2026-12-15** ([[Decisions]] ADR-015). Builds on
[[Editor Shell v1]], [[Part Placement v1]] and [[Save and Open v1]]. No Figma calls.

When one part is selected, the right-hand inspector shows these sections, top to bottom. Every edit is one
undo step (`rename_part`, `set_part_property`, `set_pin_label`) and marks the project "Unsaved changes".

## 1. Header (as now, now editable)
- Thumbnail, the **name** as a text field ("LED 1"), and the part type underneath ("LED 5 mm").
- Click the name to edit; Enter or clicking away saves, Esc cancels. An empty name goes back to the old one.
- Two names may be the same, but a small amber note says "Another part is called LED 1".

## 2. Position (as now)
X / Y / Z in cm, plus a new **Rotation** row: one number for the turn around the vertical axis, in degrees.

## 3. Properties
- Built from the part's definition (`part.json`), one row per property, label on the left, value on the right.
  Labels are written for people ("Resistance", "Tone", "Forward voltage"), not the raw keys.
- **Numbers** get a number field with the unit shown inside ("10 kΩ", "2300 Hz", "20 mA"). You can type
  units and prefixes: "4.7k", "100n", "2.2 µF". Invalid input turns the field red and isn't saved.
- **Choices** (for example active / passive, NPN / PNP, common anode / cathode) are a dropdown.
- **On / off** values (for example "Polarized") are a switch.
- **Color** (LEDs): a row of colour swatches (red, green, blue, yellow, white, orange). The LED's lens in the
  3D view changes to match.
- A property you changed shows a small dot, and hovering the row shows **Reset to default**.
- Read-only facts that describe the hardware rather than settings (pin count, package, fidelity
  "behavioural") are shown in grey at the end, not editable.

## 4. Pins
- A list of the part's pins: a coloured dot for the pin type (power red, ground black, digital blue,
  analog green, other grey), the pin's own name ("DATA"), and a text field for **your label**
  (for example "Living room sensor"). Empty means no label.
- Hovering a pin row highlights that pin on the 3D model.
- Labels will later show on wires and in the code helper; in this step they are only stored.

## 5. Bottom actions
**Duplicate** (Ctrl+D, places a copy 2 cm to the side, named "LED 2") and **Delete** (red, Delete key).

## Not in this step
Editing several parts at once, custom colours outside the swatches, editing board firmware settings
(Phase 2), wire properties (2.4), and environment values (still read-only).
