---
tags: [design, ui, phase-8]
status: approved by Mico 2026-12-21
updated: 2026-12-24
---
# Read-only Web Viewer v1 (Phase 8)

Written UI description per [[Decisions]] ADR-015, for the Phase 8 item "Read-only web viewer for shared projects (grows from the 4.6 landing page)" ([[Implementation Phases]]). Mico picked it on 2026-12-21. No Figma calls.

**Goal:** someone gets a Cirku share link and can look at the project in their browser (phone, Chromebook, school PC) without installing anything: turn around the 3D scene, tap parts, read each board's code and the wiring. To edit or run it they press **Open in Cirku** or **Download Cirku**. The desktop app stays the only place to build and simulate (ADR-008).

## What is in v1, and what is not

| In v1 | Not in v1 (later) |
|---|---|
| 3D scene, orbit/zoom/pan, mouse and touch | Running the simulation in the browser |
| Tap a part: name, type, pins, what it is wired to | Editing, saving, remixing in the browser |
| Code tab per board (read-only, syntax colours, copy button) | Signing in on the web |
| Wiring list (from → to, wire colour) | Comments, likes, view counts |
| Project title, owner name, last updated | Custom-part 3D models made by the user's AI (shown as a labelled box in v1) |
| Open in Cirku, Download Cirku, Copy link | Real network / USB settings (never shown; private to the owner's PC) |

**Update 2026-12-24:** running is now built, see section H (ADR-114).

Running in the browser would need the compiled firmware in the share (no cloud compile, ADR-008). Noted as a later idea, section G.

## A. Page layout (desktop browser)
- **Top bar** (one line): Cirku logo, project title, "by <owner> · updated <date>", then on the right **Copy link**, **Open in Cirku** (primary button) and **Download Cirku**.
- **Middle:** the 3D scene fills the page, same look as the app on **Low** graphics (fast on weak laptops). A small hint in the corner: "Drag to turn · scroll to zoom · right-drag to move". A **Reset view** button and a **Graphics: Low / High** toggle sit bottom-right.
- **Right panel** (collapsible, 340 px) with three tabs:
  1. **Part** (default empty text "Tap a part to see it"): selected part's name and type, its photo-style icon, a pin table (pin → connected to), and a "Datasheet" link when the part has one.
  2. **Code:** a board picker when there are several boards, then the sketch (Arduino C++ or MicroPython/Python) in a read-only editor with line numbers and a **Copy code** button.
  3. **Wiring:** list of every wire "Uno D13 → LED anode (red wire)". Hovering or tapping a row highlights the wire in the scene.
- Clicking a part in the scene opens the Part tab and outlines the part; clicking empty space clears it.

## B. Phone layout
- Top bar shrinks to logo, title and a **⋯** menu (Copy link, Download Cirku).
- The scene takes the top part of the screen; the three tabs become a bottom sheet you drag up.
- **Open in Cirku** is hidden on phones (no desktop app there); the bottom sheet starts with "Cirku runs on Windows, macOS and Linux. Open this link on a computer to run it."

## C. Loading and errors
- While loading: the project thumbnail (from the share) shown blurred with a progress bar "Loading 3D parts… 12 / 30".
- Bad or switched-off link: the existing landing page message "This share link was switched off or does not exist." plus Download Cirku.
- Browser without WebGL or a too-weak GPU: falls back to the thumbnail plus the Code and Wiring tabs, with the note "Your browser can't show 3D. You can still read the code and wiring."

## D. Where it lives
- One static site, `apps/share-page` grows into the viewer (Vue 3 + TresJS, reusing `@cirku/scene` and `@cirku/parts` so parts look the same as in the app).
- Hosted on the existing GitHub Pages site: `https://m1cko25.github.io/Cirku/p/?s=<slug>`. Pages has no URL rewrites, so the slug goes in `?s=` (the page already accepts that). The desktop app's **Share** link and `VITE_SHARE_BASE_URL` switch to this address. No new server or cost.
- Built-in part models (.glb) are served from the same Pages site (the Pages workflow checks out Git LFS for them). The user's own uploaded models keep coming from Supabase through the existing `share` Edge Function's signed links.
- Data comes from the existing public `GET /functions/v1/share?slug=`; nothing new in the database.

## E. Privacy and safety
- No accounts, cookies, analytics or trackers on the viewer. PRIVACY.md gets a short "Web viewer" note.
- The viewer only shows what the owner shared; switching the link off in the app stops the page working at once.
- Real network names/rules, keychain secrets, ports and local settings are never in the shared document, so they can't appear.

## F. Steps (8.14–8.18)
- 8.14 Viewer shell: Vue + TresJS in `apps/share-page`, loads the share and draws the scene (Low graphics).
- 8.15 Part, Code and Wiring panels; selection and wire highlight.
- 8.16 Phone layout, loading screen, no-WebGL fallback.
- 8.17 Host on GitHub Pages (`/p/?s=`), LFS models in the Pages build, app Share link points there.
- 8.18 Tests: unit tests for the document → view model, a Playwright check on a sample shared project, PRIVACY.md note.

## G. Later ideas (not v1)
- Embeds (an `<iframe>` for blogs and school pages), comments, view counts.

## H. Run (approved by Mico from pictures 2026-12-24, ADR-114)
- **Run bar**, top left of the scene: **Run**; while running **Pause**, **Stop** and the simulated time; while paused **Continue**. On phones it sits in the same place.
- **Serial** tab next to Wiring, with a board picker when there are several boards. Run opens it. It is there only for projects with a board that can run.
- Buttons, knobs, switches, keypads, touch pads, remotes, RFID cards and the bench supply work with mouse and touch. Nothing can be edited or saved. Small trimmer screws on modules can't be turned here.
- Lights, displays, motors, water, fire, moving objects, day and night, and buzzer sound show as in the app.
- When it can't run, Run is grey with the reason: "Can't run here yet. The owner needs to share it again from the newest Cirku.", an electrical error, numpy/OpenCV, an own board, or a browser without support.
- A small note under the bar says what does nothing here: cameras (test picture), custom parts, real internet.
- The phone note is now "Press Run to try it here. To change it, open this link in Cirku on a computer."
- **In the app:** Share shows "Compiling …" while it works, and one small line when visitors can look but not run it, with the reason.
