---
tags: [design, ui, phase-3, part]
status: approved by Mico 2026-12-16 ("yup")
updated: 2026-12-16
---
# Bench Power Supply v1 (step 3.11)

**Approved by Mico on 2026-12-16.** Mico asked on 2026-12-16 for "an AC to DC power supply, a controlled one, so the users can control the
amperes and volts" before Phase 4. Written UI description per [[Decisions]] ADR-015. No Figma calls.

## What the part is
- **Name:** "Bench power supply (0–30 V, 0–5 A)", category **Power**, next to the batteries and the MB102.
- Like a real lab supply: plugs into the wall (AC), gives an adjustable DC output. The AC side is not
  simulated; the mains cord is only part of the 3D model.
- **Behaviour (real-supply rules):**
  - You set a **voltage** (0–30 V, 0.01 V steps) and a **current limit** (0–5 A, 0.001 A steps).
  - **CV mode** (constant voltage): the output holds the set voltage while the load draws less than the
    limit.
  - **CC mode** (constant current): if the load would draw more than the limit, the supply holds the
    current at the limit and the voltage drops. A short circuit gives limit amps at about 0 V, not a fire.
  - **Output on/off** switch; off means the terminals are disconnected.
  - Parts still get their own over-voltage warnings (e.g. 12 V on an Uno's 5V pin, LED with no
    resistor) in the Problems panel, as today.

## 3D model
- A grey/black desktop box (about 26 × 16 × 12 cm, scaled like the other parts) with:
  - two **red 7-segment displays** on the front: top "V" (e.g. `05.00`), bottom "A" (e.g. `0.000`);
  - two knobs under them, **VOLTAGE** and **CURRENT**;
  - two small LEDs: **CV** (green) and **CC** (red);
  - an **OUTPUT** button with a light, and the power switch;
  - three binding posts: **+ (red)**, **− (black)**, **GND/earth (green)**; wires attach to them like pins.
- The displays show the **live** voltage and current while running, the **set** values when stopped.
  The CC LED lights when limiting.

## Inspector (when the supply is selected)
- **Output** section at the top:
  - **Voltage:** slider + number field ("5.00 V").
  - **Current limit:** slider + number field ("1.000 A").
  - **Output** on/off switch.
  - Quick buttons: **3.3 V**, **5 V**, **9 V**, **12 V** (set voltage only).
- **Live** block while running (same big tiles as the sensors): "4.98 V · 0.120 A · 0.60 W" and a mode
  badge **CV** (green) or **CC** (red).
- All three settings **can be changed while running**, and are undoable when stopped.

## In the 3D scene while running
- Hover a knob and scroll the mouse wheel to turn it (Shift = fine steps); the display follows.
- Click the OUTPUT button to switch the output on/off.

## Out of scope
- Simulating mains AC, ripple or transformer noise; multiple channels (a second dual-channel model can come later).

## Built (step 3.11, 2026-12-16)
![[phase-3-bench-psu.png]]
Running in `npm run dev`: 5 V supply, 220 Ω and a red LED; current limit set to 0.005 A, so the supply is in CC at 3.10 V / 0.005 A and the LED is dimmer. Solver details in [[Decisions]] ADR-029.

Choices made where the description was silent (for Mico to confirm):
- Wheel steps: VOLTAGE 0.1 V per notch (Shift 0.01 V), CURRENT 0.01 A per notch (Shift 0.001 A).
- Changes made while running are kept: they are written to the project when you press Stop (each is one undoable edit).
- The OUTPUT button light is amber and is lit whenever the output is on, also when stopped.
- The Live block shows no badge when the output is off.
- `v_set`, `i_limit` and `output_on` are not repeated in the Properties list (they are in Output); max voltage and current are shown there read-only.
