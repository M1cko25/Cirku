---
tags: [design, ui, phase-1]
status: approved by Mico 2026-12-15 ("follow the figma design its good to me")
updated: 2026-12-15
---
# Editor Shell v1 (steps 1.2 and 1.3)

Written UI description, **approved by Mico on 2026-12-15** ([[Decisions]] ADR-015): follow the Figma proposal. Folder rule ADR-017; components shadcn-vue with ReUI as reference (ADR-016). Visual reference:
the Figma proposal screenshots in `ui-proposal/` (`01-editor-idle.png`, `07-scene-nav-focus.png`,
`06-design-tokens.png`). This page says which parts of that proposal get built **now** and how they behave.

## Look
- Light theme from the proposal's design tokens: app background `#F6F6F7`, white panels, viewport `#ECEEF1`,
  thin `#E4E4E7` borders, one orange accent `#E0501F` for actions and selection. Dark mode later.
- Inter for text (13 px body), JetBrains Mono for numbers and code. 4 px spacing scale, small rounded corners.
- Icons: Lucide (comes with shadcn-vue, ADR-012).

## Layout (window 1280 × 800, minimum 960 × 600)
```
┌ Top bar (48 px) ───────────────────────────────────────────────────────────┐
├──┬──────────────┬──────────────────────────────────────────┬──────────────┤
│ R│ Left panel   │ 3D viewport                              │ Inspector    │
│ a│ (280 px,     │                                          │ (300 px,     │
│ i│ resizable,   │                                          │ resizable,   │
│ l│ collapsible) │                                          │ collapsible) │
│  │              ├──────────────────────────────────────────┤              │
│  │              │ Bottom panel (collapsed: 36 px tab strip) │              │
├──┴──────────────┴──────────────────────────────────────────┴──────────────┤
└ Status bar (24 px) ────────────────────────────────────────────────────────┘
```
- Panel borders can be dragged to resize. Sizes and collapsed state are remembered between launches.

## Top bar
- Left: Cirku logo, then the **project name** (click to rename inline; Enter saves, Esc cancels), then a small
  "Saved" / "Unsaved changes" label.
- Middle: **Run, Stop, Step** buttons and the sim time `00:00.000 1×`. Shown but **disabled** with a tooltip
  "Arrives in Phase 2", so the layout doesn't jump later.
- Right: **Undo** and **Redo** icon buttons (also Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y), greyed out when there is nothing
  to undo or redo. The "3D / Breadboard / Split" switch, Assistant, Share and the avatar are **left out** until
  their phases (2.4, 6, 4).

## Left rail and left panel
- Narrow icon rail with **Parts** and **Scene** now. Net, World and Code are added in their phases.
- **Parts** (default): title "Parts" with the count, a search box (Ctrl+K focuses it), filter chips
  All / Boards / Sensors / Output / Input / Power / Other, then cards in a 2-column grid grouped by category,
  each with the part's thumbnail and name (from `packages/parts`). In 1.2 the cards are not draggable yet;
  dragging into the scene comes in 1.4.
- **Scene**: a list of the placed parts (name and icon). Click selects; the eye icon hides/shows in the viewport.
  Empty state: "Nothing placed yet. Drag a part from Parts into the scene."

## 3D viewport (step 1.3)
- Grid floor in metres (1 cm cells, fading out with distance), soft ambient + one directional light with shadows.
- **Camera**: left-drag orbit, right-drag pan, wheel zoom, F focuses the selected part, H goes home.
- Top-right of the viewport: a segmented control **Perspective / Top / Front** that animates the camera
  (about 300 ms) to that preset, and a fullscreen button that hides the side panels (Esc returns).
- Bottom-left: a small chip "N parts · M wires".
- Bottom-centre: a floating toolbar Select / Move / Rotate / Delete / Undo. In 1.3 only Select, Delete and Undo
  work; Move and Rotate become active with the gizmo in 1.4.
- A one-line hint bar above the toolbar the first time: "Left-drag orbit · Right-drag pan · Scroll zoom · F focus";
  it hides after the first camera move.
- The camera view is saved in the project (`scene.camera`) so a reopened project looks the same.

## Inspector (right)
- Nothing selected: project summary (name, part and wire counts) and the room environment values (read-only
  for now).
- One part selected: header with thumbnail, name (editable) and part type; **Position** X / Y / Z in centimetres
  with number inputs. Editing a field runs the `move_part` command, so undo works. Properties and pins come in 1.7.

## Bottom panel
- Collapsed by default to a tab strip: **Serial monitor, Problems**. Opening a tab shows an empty state
  ("Run a board to see its serial output", "No problems"). Code editor, plotter and real content arrive in Phase 2.

## Status bar
- Left: "Ready". Right: frame rate (`60 fps`) and "Saved locally" / "Not saved".

## Not in this step
Saving and opening files (1.6), dragging parts in and the move/rotate gizmo (1.4), the property editor (1.7),
wiring (2.4), running code (Phase 2), dark mode.
