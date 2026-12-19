---
tags: [design, ui, phase-7]
updated: 2026-12-18
author: Claude (Opus 5.5)
status: draft, waiting for Mico's approval (ADR-015)
---
# Phase 7 UI v1

Written description of every Phase 7 step that changes the UI, for Mico's approval before any code
([[Decisions]] ADR-015, ADR-068). Steps from [[Implementation Phases]]. Styling follows the existing
shell ([[Editor Shell v1]]): shadcn-vue, zinc greys, the app's light/dark theme.

## A. Splash screen (7.10)
- A small borderless window, 480 × 300, centred, rounded corners, the app's dark background in dark
  mode and white in light mode. It appears the moment Cirku starts, before the main window is ready.
- Centre: the Cirku logo (about 96 px) playing the logo animation (section B). Under it "Cirku" in
  the app font, and under that a small grey line with the version ("v0.7.0").
- Bottom: one grey status line that says what is happening ("Loading parts…", "Preparing the
  Arduino compiler…", "Opening last project…") and a thin progress bar when the step has a known
  size (the first-launch copy of the compiler data, 2.11).
- The main window opens hidden and is shown when it has drawn its first frame; the splash then fades
  out (200 ms). It never stays less than 0.8 s (no flash) and never blocks: if start takes over 20 s
  it shows "Still starting… this can take a minute the first time".
- If start fails, the splash shows the error in one line with "Copy details" and "Quit".

## B. Loading animation: the animated logo (7.11)
- **The animation:** the logo is drawn as a circuit. Its outline traces in like a copper track being
  routed (about 0.8 s), the pads/dots light up one after another like LEDs, then a small pulse runs
  along the track in a loop while waiting. Respects the OS "reduce motion" setting (then only a
  slow fade in and out). Made as an SVG with CSS animation, no video, so it stays sharp and small.
- **Where it replaces spinners** (there are about 15 spinners today):
  - Splash screen (large, 96 px).
  - Opening a project and the project list loading: centred in the viewport, 64 px, with the step
    in grey under it ("Loading models…").
  - Compiling: the small 16 px version in the Compile button and the status bar, so the button
    keeps its size.
  - Long downloads (ESP32 toolchain, Pyodide packages): 32 px in the download dialog next to the
    progress bar.
- Small inline spinners inside inputs and list rows stay as they are (a logo is too busy at 12 px).

## C. Wiring polish (7.12)
Mostly speed and feel; what you see:
- **Dragging a wire:** the wire follows the cursor without lag in big scenes (the circuit is solved
  once when you drop it, not on every mouse move).
- **Snap preview:** when a wire end or a part's male pin comes within about 3 mm of a breadboard
  hole, a female header socket or another pin, the target glows green and a ghost shows where it
  will sit. Holes that would short something (e.g. two pins of one part in the same breadboard
  strip it shouldn't be in) glow amber, with the reason in a small tooltip.
- **Smoother seating:** on release the pin slides into the hole over 120 ms and sits at the right
  depth (pins into breadboards and female headers go in, not float on top). A part with several
  pins snaps only when all its pins line up, and shows which pins are off if they don't.
- **Magnet range** is the same at any zoom (measured on screen, about 12 px), so snapping is easy
  zoomed out and precise zoomed in.
- Hold **Alt** while dragging to turn snapping off.

## D. Part Builder: XYZ fields you can scroll and drag (7.13)
Applies to every number field of the Part Builder (body and feature X/Y, rotation, size, pin
positions):
- **Scroll wheel** over a field changes it: one notch = one step (0.1 mm for positions, 1 mm with
  Ctrl, 0.01 mm with Shift; 15° for rotation, 1° with Shift). The page does not scroll while the
  pointer is over a field.
- **Drag** on the field's label (the cursor becomes ↔) to slide the value like Blender; same
  modifiers. Click into the field to type as today.
- The body or feature **moves live** in the 3D preview as the number changes, and the edited
  feature is outlined in the preview while you scroll or drag.
- One scroll or drag gesture is one undo step.

## E. Behaviour scripts (7.9)
In the Part Builder's **Behaviour** section (today: None / Based on / Template / Script from the
package):
- "Script" is always offered, not only when a package has one. Choosing it opens a code box under
  the selector (the same Monaco editor as the code panel, JavaScript, about 15 lines tall, can be
  enlarged) with a starter script and a link "How behaviour scripts work".
- **Test** button under the box: runs the script in the sandbox against a quick test (a few hundred
  steps, pins toggled). The result shows below in one line: green "Passed: drives OUT, reads SIG"
  or red with the error and line number. Save stays disabled until the test passes (as now).
- **What it did:** after a pass, a small table shows each pin the script read or drove and the last
  value, so you can see it does what you meant.
- In the simulation, a part with a script behaves live. If the script throws or runs too long while
  simulating, the part shows a red badge "Script stopped" in the viewport with the reason on hover;
  the rest of the simulation keeps running.
- **From an AI:** when the assistant or an outside AI (MCP) makes a part with a script, the
  assistant's proposed-change card shows "Includes a behaviour script (N lines) · Test passed" with
  a "View script" link that opens it in the Part Builder. AI-made parts keep the "AI-made,
  unverified" badge until you open and save them yourself.

## F. Other Phase 7 steps that touch the UI (short, more detail when their turn comes)
- **7.1 Templates:** the New project dialog gets a "Start from a template" row with three cards
  (Smart room, Greenhouse, Parking sensor), each with a picture, a one-line description and the
  boards it uses.
- **7.2 Onboarding:** on first launch a tour of 5 short tooltips (parts panel, viewport, wiring,
  code + compile, Run) with "Next" and "Skip", and a "Build a smart room in 15 minutes" lesson in a
  side panel with checkable steps. It can be restarted from Help.
- **7.3 Performance:** a small "CPU budget" chip in the status bar while simulating (e.g. "3 boards ·
  1.0× real time"), amber when the simulation falls behind real time, with tips on hover.
- **7.5 Feedback and crash reports:** a "Send feedback" item in Help that opens a small form
  (message, optional screenshot, optional email). **Crash reports and usage stats are asked on
  first launch** (Mico 2026-12-19, ADR-069): one card in the first-run tour, "Help improve Cirku?",
  with two switches, "Send crash reports" and "Send anonymous usage stats", both off, and a
  "What is sent" link; "Continue" keeps whatever is chosen. Nothing is sent before that answer.
  Both switches are also in Settings → Privacy.

## Not in this design
- No new colours or fonts. No sound.
- Phase 8 custom chips have no UI yet; they get their own design later.
