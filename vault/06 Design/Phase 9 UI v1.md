---
tags: [design, ui, phase-9]
status: draft, waiting for Mico's approval
updated: 2026-12-21
---
# Phase 9 UI v1 (gate levels, stacking boards, camera preview)

Written UI description per [[Decisions]] ADR-015. No Figma calls. Covers the three UI steps of Phase 9 in [[Implementation Phases]]: 9.9 (gate levels), 9.17 (mounting expansion boards) and 9.5 (camera preview). Everything else in Phase 9 reuses screens that already exist (parts panel, Problems panel, Serial Monitor, Network panel).

## A. Gate ICs in the inspector (9.9)
- Select a gate chip (for example U1, 74HC08). The inspector shows a **pinout drawing** of the chip from above: notch on the left, pins 1–7 on the bottom row and 8–14 on the top, each with its name (1A, 1B, 1Y, … VCC, GND).
- While the simulation runs, each pin has a small **level dot**: green = HIGH, grey = LOW, hollow orange = floating, red = problem (output shorted). Hovering a pin shows its voltage ("1Y: 4.98 V, HIGH").
- Under the drawing, a **gate table**, one row per gate: "Gate 1: A=1 B=0 → Y=0". It updates live and freezes when you pause.
- If VCC or GND is not connected, the drawing is dimmed with the note "No power: connect pin 14 to VCC and pin 7 to GND". The same message is in the Problems panel.
- 74HC595: the same pinout drawing, plus an 8-box strip showing the **shift register** and a second strip for the **latched outputs** QA–QH, so you can watch bits move on each clock.
- In the 3D view, a chip has no lights of its own (like the real one); hovering a pin shows the same tooltip as the inspector.

## B. Mounting expansion boards (9.17)
- **Dragging a shield, HAT or base board** from the parts panel over a board it fits: the board's header outline glows orange and a see-through "ghost" of the shield snaps onto the headers. Let go to mount it. Over the empty floor or breadboard it places normally, unmounted, like any part.
- Boards it doesn't fit (an Uno shield over a Pi) show a red outline and the tip "This shield fits Uno and Mega". Letting go there places it beside the board, not on it.
- **ESP32 / NodeMCU base boards** work the other way round too: dragging an ESP32 DevKit onto a base board snaps it into the base's sockets.
- **Stacking:** a second shield can be dragged onto a mounted shield that has pass-through headers (the sensor shield doesn't, so the tip says "Nothing can stack on the sensor shield").
- **Selecting:** clicking selects the top board in the stack; the inspector has a small **stack list** ("Ethernet shield → Uno") where any layer can be picked. Moving the bottom board moves the whole stack. **Unmount** (a button in the inspector, or dragging the shield off with Alt held) lifts it off and places it next to the board.
- **Inspector for a mounted board:** "Mounted on: Uno (U2)" and a **pins used** list, for example "D10 CS, D11 MOSI, D12 MISO, D13 SCK (Ethernet)". Pins another mounted board also uses are marked with a red dot and a link to the Problems panel message ("Motor shield and Ethernet shield both use D10").
- **Wires:** wires can still plug into the pass-through female headers of a shield, the same way they plug into the Uno's sockets today.
- **2D breadboard view:** a mounted shield is drawn as an outline on top of its board with its name, not as a separate part.

## C. Camera preview (9.5)
- A camera part (ESP32-CAM's OV2640, Pi Camera v2/v3) shows a thin **view cone** in the 3D scene while it is selected, so you can aim it. Its inspector has **Picture source**: 3D scene (default) / Webcam / Image or video file, plus resolution and field of view.
- **Camera preview panel**: a new tab next to Serial Monitor at the bottom, "Camera". It shows what each camera sees while running, with a picker if there are several cameras. Under the picture: resolution, frames per second, and the source ("3D scene", "Webcam (live, not repeatable)").
- Buttons: **Snapshot** (saves a PNG next to the project) and **Pop out** (a small floating window you can move over the 3D view).
- Choosing Webcam asks the OS for camera permission only at that moment. If permission is refused, the preview says so and falls back to the 3D scene.
- On Low graphics, the preview updates less often and says "Low graphics: 5 fps".
- When an ESP32-CAM streams through the virtual network, the existing virtual browser view shows the stream; the Camera tab still shows the raw frames.

## D. Not in v1
- Editing a chip's internals or making custom ICs (custom chips are Phase 12).
- Recording camera video to a file; multiple webcams.
