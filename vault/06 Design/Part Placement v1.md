---
tags: [design, ui, phase-1]
status: approved by Mico 2026-12-15 ("good for me, order Joshua to build that")
updated: 2026-12-15
---
# Part Placement v1 (step 1.4)

Written UI description, **approved by Mico on 2026-12-15** ([[Decisions]] ADR-015). Builds on the approved
[[Editor Shell v1]]. Visual reference: `ui-proposal/02-placing-part.png` (placing a part) and
`01-editor-idle.png` (selected part with the move handle). Do not call Figma.

## 1. Real 3D models in the scene
- Every placed part shows its real model (`model.glb` from `packages/parts`), at real size in metres.
- Models load in the background; while one loads, a light grey box of the right size stands in for it.
- If a model fails to load, a red-outlined box shows and the Problems tab lists "Model for <part> could not load".

## 2. Dragging a part in from the Parts panel
- Press on a part card and drag it into the viewport. The card gets an orange outline while dragging
  (as in `02-placing-part.png`).
- Over the viewport, a **see-through ghost** of the model follows the mouse, sitting on whatever is under the
  cursor: the floor, or the top of another part (for example on top of a breadboard). An orange footprint shows
  where it will land.
- A small dark tooltip next to the cursor says "<Part name> · Release to place · R rotate · Esc cancel".
- **Snapping:** the ghost snaps to the project's grid (5 mm by default). Hold **Shift** to place freely.
- **R** turns the ghost 90° around the vertical axis. **Esc** or dropping outside the viewport cancels.
- **Release** places it. This runs the `add_part` command, so one Ctrl+Z removes it. The new part gets a name such as
  "LED 1", "LED 2", and is selected.
- Also possible without dragging: **double-click** a part card to drop it in the middle of the view.

## 3. While placing: the inspector
- The inspector shows "Placing <Part name>" with its thumbnail and type, the list of its **pins** (name and type,
  for example VCC, DATA, GND) and a **Shortcuts** box: R rotate 90°, Shift place freely, Esc cancel.
- The proposal's "Pins to connect → D7 (suggested)" and "Auto-wire" switch are **not** in this step; they need
  wiring (2.4).

## 4. Selecting parts in the scene
- **Click** a part to select it: an orange outline appears around it, the Scene list highlights it and the
  inspector shows it (as now). Click empty space or press Esc to deselect.
- **Hover** shows a thin grey outline and the pointer cursor.
- **F** focuses the camera on the selected part, **Delete** removes it (undoable).
- One part at a time in this step; multi-select comes later.

## 5. Move and rotate handles (the bottom toolbar now works)
- **Select (V):** click to select, as above.
- **Move (G):** the selected part shows the three-arrow move handle (red X, green Y up, blue Z), as in
  `01-editor-idle.png`. Drag an arrow to move along that axis, or drag the part itself to slide it on the
  surface under it. Snaps to the grid; Shift for free.
- **Rotate (R when a part is selected):** a rotation ring around the part; snaps to 15°, Shift for free.
- Each finished drag is **one** undo step (`move_part`), not one per mouse movement.
- The inspector X / Y / Z fields update live while dragging.

## 6. Keeping it on the ground
- Parts can't be dragged below the floor. A part dropped on top of another rests on its top surface.
- Parts may overlap for now (no collision blocking); an overlap warning comes with the electrical checks later.

## Not in this step
Breadboard hole/row snapping and pins plugging into the breadboard, auto-wire, wires (2.4), multi-select,
copy/paste, saving to a file (1.6), the property editor (1.7).
