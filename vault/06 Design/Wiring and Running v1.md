---
tags: [design, ui, phase-2]
status: approved by Mico 2026-12-15 ("build it")
updated: 2026-12-15
---
# Wiring and Running v1 (Phase 2 screens: steps 2.4, 2.6–2.9, 2.11)

Written UI description, **approved by Mico on 2026-12-15** ([[Decisions]] ADR-015). Builds on the
Phase 1 screens. Visual reference: `ui-proposal/03-wiring.png` (wiring) and `04-running-serial.png`
(running with code and serial). No Figma calls. The engine underneath (2.1–2.3) has no UI.

## A. Wiring (2.4)

### View switch
- A new segmented switch in the top bar, right side: **3D · Breadboard · Split**.
  - **3D**: the scene as now.
  - **Breadboard**: a flat, top-down 2D drawing (SVG, ADR-013) of the same parts: board outlines with
    labelled pins, breadboard holes, components as simple symbols. Pan with right-drag, zoom with the wheel.
  - **Split**: 3D on the left, Breadboard on the right; selecting in one selects in the other.

### Drawing a wire (same in both views)
- New **Wire tool** in the bottom toolbar (curved-line icon, shortcut **W**).
- Hovering a pin or breadboard hole highlights it and shows a dark tooltip: "Uno D7 · Digital I/O · 5 V".
- Click a pin to start; a dashed wire follows the mouse. **Click** empty space to add a bend point;
  **Backspace** removes the last bend; **Esc** cancels. Click a second pin/hole to finish.
- A finished wire is one undo step (`add_wire`). In 3D, wires are drawn as round cables that sag
  slightly between their ends; in Breadboard view, as coloured lines with rounded bends.
- Wire colour defaults by what it connects: red to 5V/3V3, black to GND, otherwise the next of
  yellow / blue / green / orange.
- Parts placed on a breadboard plug into it: their pins snap to the nearest holes (this was left out
  of step 1.4) and count as connected to that row.

### Wire inspector (right panel, when a wire is selected)
- Title "Wire", subtitle "Uno D7 → breadboard J23".
- **Colour** swatches (red, black, yellow, blue, green, orange, white).
- **Style**: Curved / Straight / Bent (3D look only).
- **Net** name (editable, e.g. "D7_DATA"; default is the board pin name).
- **Delete** button. Selecting a wire and pressing Delete also removes it.

### Nets list (inspector, when nothing is selected)
- Under the project summary: **Nets** with a coloured dot, name and pin count ("GND · 4 pins").
  A net with only one pin shows "open" in amber. Clicking a net highlights all its wires and pins.

## B. Code and running

### Code tab (2.8)
- The bottom panel gets a **code tab** named after the sketch ("sketch.ino") as its first tab, then
  Serial monitor, Plotter, Problems. Opening it expands the panel; the panel stays resizable.
- One sketch per board. If the project has several boards, a small dropdown at the left of the tab
  picks the board ("Uno 1").
- Editor: Monaco with Arduino C++ highlighting, line numbers, the app's light theme. New boards start
  with the Blink sketch.
- Right side of the tab bar: "Arduino C++ · Uno", a **Compile** button, and after a compile
  "Compiled in 2.1 s · 4.2 KB" (or "3 errors" in red).
- Compile errors show as red squiggles and in the **Problems** tab; clicking one jumps to the line.
- "Upload .hex…" in a small "⋯" menu next to Compile, for using a hex built elsewhere.

### Run controls (2.6)
- Top bar centre (exists, now enabled): **Run** (orange) → while running it becomes a green
  "● Running" pill, plus **Pause**, **Stop**, **Step** (one time slice) and the sim clock
  "00:12.480" with a speed selector (0.25×, 0.5×, 1×, 2×, 4×).
- Run compiles first if the code changed; if compile fails, it doesn't start and opens Problems.
- While running, editing parts and wires is locked (the toolbar greys out, a tooltip says
  "Stop the simulation to edit"); camera moves still work.
- Status bar left: "Uno 1 · running"; right: "Sim 1.00× real time · 60 fps".

### Live view while running
- LEDs glow in 3D with brightness from PWM; push buttons can be clicked in 3D (press and hold);
  potentiometer knobs can be dragged. (2.5)
- A pin that changes shows a small label above it for a moment ("D13 HIGH").
- Selecting a part while running shows a **Live** badge in the inspector and its pins with their live
  level (HIGH / LOW / PWM 42 % / ADC 512).

### Serial monitor (2.7)
- Bottom tab "Serial monitor": header "● Serial · Uno 1", a baud selector (default 9600) and a
  clear button. Output lines with sim-time stamps ("00:05.012"); auto-scrolls unless you scroll up.
- Input box "Send to board…" + **Send** (Enter); line ending option (none / \n / \r\n).
- When the code tab is open too, Serial shows to the right of the code (as in `04-running-serial.png`).

### Plotter (2.7)
- Bottom tab "Plotter": draws numbers the board prints (one line per sample, comma- or space-separated)
  as lines over sim time, with a legend; pause/clear buttons.

### Problems: electrical checks (2.9)
- Problems tab lists issues with an icon and a "Show" link that selects the part/wire:
  "LED 1 has no resistor in series", "Short between 5V and GND", "5 V wired into a 3.3 V pin (ESP32 GPIO4)".
- Errors (short) block Run with a message; warnings don't.
- A count badge on the tab ("Problems 2").

### Toolchain (2.10–2.11)
- First launch: a small card bottom-right "Setting up the Arduino compiler… 45 %" while the bundled
  AVR core is copied; it disappears when done. Status bar left shows "AVR core ready · offline".
- Using an ESP32 or RP2040 board the first time: a dialog "The ESP32 compiler isn't installed yet
  (about 300 MB). Download now?" with Download / Later, then a progress bar.
- **Settings → Compilers** (new Settings dialog from the File menu, Ctrl+,): list of installed cores
  with version and disk use, Update and Remove buttons.

## Not in this phase
The left rail's NET, WORLD and CODE sections, environment sliders while running, the Assistant,
Share and account avatar from the Figma screens. Multiple sketch files per board, debugging
(breakpoints), and a library manager.
