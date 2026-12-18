---
tags: [design, ui, phase-6-polish]
status: approved by Mico 2026-12-18
updated: 2026-12-18
---
# Viewport Tools v1 (Blender-style tools and multi-select)

Written UI description per [[Decisions]] ADR-015. No Figma calls. Asked for by Mico on 2026-12-17 after testing Phase 6.

## A. Left rail label
- The rail item "ASSISTANT" overlaps its neighbours. Rename it **"AI"** (same sparkle icon); the panel header keeps the full word "Assistant".
- All rail labels get the same fixed width with centred text, so a long label can never push past the rail again.

## B. Tool bar (bottom of the 3D view, where Select / Move / Rotate are today)
Tools, left to right, each with a key shortcut shown in its tooltip:
1. **Hand (H)**: left-drag pans the view, scroll zooms. Nothing is selected or moved, so it is safe to look around a big scene.
2. **Select (V)**, the default: click a part to select it; **drag on empty space draws a selection box** (thin orange outline with a light fill) and selects every part inside when you let go.
   - **Shift**+click or Shift+box adds to the selection; **Ctrl**+click or Ctrl+box removes from it; **Ctrl+A** selects all; **Esc** or a click on empty space clears it.
3. **Move (G)** and **Rotate (R)**: work on the whole selection. One gizmo sits at the centre of the selected parts; dragging moves or rotates them together, and one Ctrl+Z undoes it.
4. **Wire (W)**: unchanged.
- Camera change: today left-drag on empty space orbits. Because the Select tool now uses left-drag for the box, orbit moves to **middle-drag or Alt+left-drag** (as in Blender). Right-drag still pans and scroll still zooms in every tool. The hint bar under the view shows the controls of the current tool.

## C. Working with a multi-selection
- Selected parts all get the orange outline; the first one picked has a slightly brighter outline (the "active" part, as in Blender).
- **Inspector** with 2 or more parts: "3 parts selected", their names as a list (click one to make it the only selection), shared actions **Duplicate**, **Delete**, **Align** (left / centre / right, front / back) and **Distribute evenly**, and position fields that move the whole group.
- **Delete**, **Ctrl+D** (duplicate) and **Ctrl+C / Ctrl+V** act on the whole selection; wires between copied parts are copied too.
- The AI assistant's "Selection" chip sends every selected part.
- While the simulation runs, box-select still works (to inspect), but Move and Rotate stay disabled as today.

## D. Not in v1
- Lasso select, select by type ("all LEDs"), and grouping parts into a named group.

## Built (2026-12-18)
Implemented as written; decisions in [[Decisions]] ADR-063 to ADR-065. Two small additions to check: the Home view moved to the **Home** key (H is Hand now), and the 2D Breadboard view keeps single select (Shift+click adds, Ctrl+click removes) without a drag box.
