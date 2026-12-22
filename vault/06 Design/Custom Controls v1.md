---
tags: [design, ui, plan]
updated: 2026-12-22
author: Claude
status: approved by Mico 2026-12-22
---
# Custom Controls v1 (hands-on controls for user-built parts)

Plan and written UI description for v1.1.0, per [[Decisions]] ADR-015: Mico agreed to the idea on 2026-12-22 and approved the screens the same day. Extends section E of [[World and Custom Parts v1]].

**Why:** a custom part can react by itself (copy of a part, template, or script) but a person can't press, slide or tap anything on it. The live controls of the inspector and the 3D view are tied to fixed library part ids.

## A. Part builder: new "Controls" section
- Sits between **Pins** and **Behaviour**. Empty text: "Add a button, slider or other control that people use while the simulation runs."
- **+ Add** opens a menu: **Button, Switch, Slider, Number, Text, Tap an object**. Each control is a small card like the ones in "Parts on the board": type, id (used in the script), label, duplicate, delete, and up/down to reorder. At most 32 controls.

| Control | Settings | Value the script reads |
|---|---|---|
| Button | (none extra) | `true` while held |
| Switch | starts On / Off | `true` / `false` |
| Slider | min, max, step, unit, start value, "Spring back when released" (for joysticks) | number |
| Number | min, max, step, unit, start value | number |
| Text | start value, max length (up to 200) | text |
| Tap an object | list of objects, each a name and a value (Thumb = 1) | the object's value while it is on the part, else `null` |

- **What it does** (on every card):
  - *Send to the script* (default when the behaviour is a script).
  - Button and Switch: *Connect two pins*, with two pin pickers. Works like a real push button, no script needed.
  - Slider: *Set a pin's voltage*, with one pin picker and the voltages at min and max. No script needed.
- **Where it is on the model** (Button, Switch, Tap an object; optional): **Pick on model**, then click a piece of the board (built boards) or a spot on the model (own `.glb`, with a spot size in mm). The spot is outlined in orange while the card is selected. Without one, the control is only in the inspector.
- The behaviour help text and the starter script gain an example: `if (inputs.controls.up) …`.
- **Test** also works each control once, and "What the script did" lists the controls it read.
- Checklist lines that block Save: "Two controls use the id up", "Slider level: min must be below max", "Button up connects a pin that doesn't exist", "Control up sends to a script, but the part has no script".

## B. Inspector while running
- A selected custom part shows **Live Control** (same heading and place as built-in parts), with its controls in the maker's order:
  - Buttons: hold to press; short labels sit up to 4 per row, so a keypad looks like a keypad.
  - Switches: on/off. Sliders: value and unit on the right. Number and Text: apply on Enter or when leaving the box.
  - Tap an object: pick the object, then **Tap** (1 second) or the **Hold on part** switch, the same as the RFID card controls in v1.0.1.
- While stopped, the section is called **Controls**: switches, sliders, numbers and text can be set as this part's start values and are saved with the project. Buttons and Tap are greyed out with "Run to use".
- On Stop everything returns to the start values.
- If the script stopped, the controls are greyed out and the existing "Script stopped" message shows.

## C. 3D view while running
- Hovering a clickable spot shows a hand cursor and a tooltip with the label.
- Button: press and hold; a button built in the part builder sinks a little. Switch: click to flip. Tap an object: click taps the object chosen in the inspector (the first one by default).
- Sliders, numbers and text are inspector only. The 2D breadboard view has no clickable spots on custom parts in this version.

## D. Copies of built-in parts
- A copy of a button, switch, potentiometer, DIP switch, touch sensor, keypad or IR remote gets the original's live controls in the inspector and in 3D, with nothing to set up.
- The builder's Controls section then says "Includes the controls of Push button 6 mm". Own controls on such a copy can only use *Connect two pins* and *Set a pin's voltage*.

## E. Outside AIs
- `create_custom_part` takes `controls`; `validate_custom_part` explains mistakes in them.
- `trigger_event` gains `set_control` (part, control, value), so an AI can press what it built and check the result.
- `get_building_guide` gets a short section with a keypad and a joystick example.

## F. Rules
- Controls travel with the part in `.cirkupart` files, in projects and in shares. Parts without controls stay as they are.
- A project that uses controls still opens in v1.0.x, without the controls. A script written for controls may show "Script stopped" there.
- A quick press always reaches the script, even if it is shorter than its 5 ms step.
- The simulation stays repeatable: a control only changes something at the simulated moment it was used.

## Steps
- **CC.1 Data model:** `controls` schema in `packages/parts/src/custom`, limits, checklist rules, read/write in `.cirkupart`, embedded project copies and shares; old files load unchanged. Check that manifest/meta parsing in v1.0.x ignores the new field.
- **CC.2 Simulation:** one `setControl(partId, controlId, value)` path (store, engine, worker, session); `inputs.controls` in the script step with quick-press latching; *Connect two pins* through the existing behaviour `bridges` output; *Set a pin's voltage*; reset on Stop.
- **CC.3 Copies:** resolve a custom part to the part it is based on wherever code checks fixed ids (`PartInspector.vue`, `SceneRig.vue`, `Breadboard2DView.vue`, `netSolver.ts`) and let passive input parts be copied (today "Based on" lists only parts with a behaviour module).
- **CC.4 Builder:** Controls section, Pick on model, Test, help text.
- **CC.5 Inspector and 3D:** live controls, clickable spots, tooltips. Reuse the RFID Tap / Hold control once the v1.0.1 sensor work is merged, so start this step after it.
- **CC.6 Outside AIs:** tool inputs, `set_control`, building guide.
- **CC.7 Tests and example:** exit gate below, plus an example custom keypad part.

**Exit gate:** a custom 12-key keypad and a custom joystick, built once by hand and once by an outside AI, drive an Uno sketch: pressing a key in 3D and in the inspector prints it on Serial, and the joystick sliders change `analogRead`. A copied push button works without any setup. Export and import keep the controls.

## Not in this version
- Dragging sliders or knobs on the 3D model; animated custom levers.
- Controls that change the part's look (screens, lights) from the script.
- Bringing real RFID cards of the scene to a custom reader.
