---
tags: [design, ui, phase-3]
status: approved by Mico 2026-12-16 ("for phase 3 screen is good to me but put also low graphics option")
updated: 2026-12-16
---
# World and Custom Parts v1 (Phase 3 screens: steps 3.5–3.9)

Written UI description, **approved by Mico on 2026-12-16** with section F added at Mico's request ([[Decisions]] ADR-015). Builds on the
Phase 1–2 screens. Visual reference: `ui-proposal/04-running-serial.png` (environment sliders in the
inspector). No Figma calls. The engine parts (3.0–3.5 behaviour, sensors, actuators, environment model)
have no new screens.

## A. World rail section (3.4–3.6)
- The left rail gets a third icon **WORLD** (sun icon) under PARTS and SCENE.
- The World panel shows, top to bottom:
  - **Time of day:** a 24 h slider with a sun/moon icon, "Day length" (real 24 h · 10 min · 1 min ·
    custom), and a **Day/night cycle** switch. The 3D scene light follows it (warm low sun, dark blue night).
  - **Zones:** a list ("Room", "Outside", "Plant pot"…) with + Add zone. Selecting a zone shows its
    box in 3D (translucent, resizable with handles) and its values below.
  - **Zone values:** Temperature °C, Humidity %, Light lux, Soil moisture % — each a slider plus a
    number field, and a small 60-second sparkline of the value while running.
  - Values can be changed **while running**; sensors pick them up on their next read.
- Selecting a sensor while running shows its readings in the inspector (as in the Figma: big
  "24.6 °C · 51 %" tiles) and an "Environment here" block with the zone it sits in.

## B. Walking person (3.5)
- In the World panel, **People**: + Add person. A simple grey figure appears in 3D.
- **Draw path** button: click points on the floor to make a path (dots joined by a dashed line),
  Enter to finish, drag dots to adjust, right-click a dot to delete it. Speed (slow walk / walk / run)
  and Loop / back-and-forth.
- While running, the person walks the path; PIRs they pass trigger; ultrasonic sensors see them.
- A person can be paused or hidden with the eye icon in the list.

## C. Importing a room or object model (3.7)
- File menu → **Import model…** (also drag a file from Explorer into the viewport). Accepts GLB,
  glTF, OBJ, STL.
- A small dialog while it converts: file name, progress bar, then a summary: size in metres, triangle
  count, and warnings ("120 k triangles — may slow the scene", "STL has no units").
- STL/OBJ without units: a choice **millimetres / centimetres / metres / inches**, with a live size
  preview ("2.4 m × 3.1 m × 2.6 m").
- Imported models appear in the Scene list under **Models**, are placed at the centre, and can be
  moved/rotated like parts. Room models are locked by default (lock icon) so you don't drag them by accident.

## D. Model setup screen (3.8)
- Opens after import (or right-click a model → **Set up model…**). Full-window editor with the model
  in the middle, a toolbar on the left and a properties list on the right; **Done** / **Cancel** top-right.
- Tools:
  - **Surfaces:** click a face/mesh to set its material: wood, glass, concrete, metal, fabric, plant.
    (Used by sensors later: ultrasonic echo, light.)
  - **Zones:** draw a box to make an environment zone ("Kitchen").
  - **Mount points:** click to add a named point where parts snap ("Wall above door").
  - **Moving parts:** pick a mesh and give it a hinge or slide axis (door, window, drawer), with an
    open/closed range. A slider previews it.
- Settings are saved next to the model (sidecar JSON) and inside the project.

## E. Custom parts (3.9)
- Parts panel: a new filter chip **My parts** and a **+ New part** button at the end of the list.
- **Part builder** (full-window, like model setup): left side form, right side live 3D preview.
  - **Start from:** blank, an existing part ("based on Uno"), or **Open spec file…** (a `spec.json` your
    AI wrote) / **Import .cirkupart…**.
  - Sections: **Info** (name, category, description, source/datasheet link), **Body** (board size,
    colour, holes), **Parts on the board** (add header, chip, USB, button, LED, label… each with
    size and position fields), **Pins** (table: id, label, type, voltage; or click a header pin in the
    preview to name it), **Behaviour** (based on an existing part, a template like "digital output",
    or none).
  - A checklist at the bottom shows what's still wrong ("3 pins have no voltage") and keeps **Save**
    disabled until it's clean.
  - **Or bring a model:** "Use my own .glb" swaps the preview to the uploaded model and opens pin
    placement: click on the model to drop each pin.
- Saved parts live on this PC (`custom-parts/`) and show an **"AI-made, unverified"** or **"Custom"**
  badge on their card until you tick "I checked this part" in the builder.
- Right-click a custom part card: Edit, Duplicate, Export .cirkupart, Delete.
- Projects using a custom part keep a copy inside the file, so they open on other PCs.

## F. Graphics quality (added at Mico's request, so low-end laptops can run Cirku)
- **Settings → Graphics** (the Settings dialog from Phase 2): **Quality: Low · Medium · High · Auto** (default Auto).
  - **Low:** no shadows, simple lighting (no day/night light colour, only brightness), lower render resolution on
    high-DPI screens, fewer grid lines, model detail reduced for far-away parts, frame rate capped at 30 fps.
  - **Medium:** soft shadows only from the sun, normal resolution, 60 fps cap.
  - **High:** everything on, no cap.
  - **Auto:** starts at High; if the frame rate stays under 30 fps for 5 seconds it steps down one level and
    shows a small note in the status bar ("Switched to Medium graphics for speed · Undo").
- The status bar fps readout gets a tooltip with the current quality level; clicking it opens Settings → Graphics.
- The simulation itself is not affected by the graphics level (same results on every level).

## Not in this phase
Uploading/sharing custom parts (Phase 4), the AI assistant building parts for you (Phase 6), sound
for the buzzer if it's not easy, weather, multiple people interacting, and physics for moving parts.
