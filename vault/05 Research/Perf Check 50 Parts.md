---
tags: [research, performance, phase-1, phase-3, phase-4]
updated: 2026-12-16
---
# Perf check: 50 placed parts (step 1.8)

Goal from [[Implementation Phases]] 1.8: 50 placed parts stay above **60 fps** on a mid-range laptop in
WebView2 (Windows) and WKWebView (macOS); note the WebKitGTK (Linux) result.

## How to repeat
1. `node tools/perf/make-perf-project.mjs` writes `apps/desktop/perf/fifty-parts.cirku`: 50 different
   part types (boards, sensors, actuators, displays, breadboard…), 10 × 5 grid, 8 cm apart, deterministic ids.
2. Build the release app (`npm run build`, or `npm run build -- --no-bundle` for just the exe).
3. Open the file in the app (File → Open, or pass the path: `cirku.exe path\to\fifty-parts.cirku`).
4. Wait for all models to load, read the fps in the status bar (bottom right), then orbit/zoom and read it again.

## Results

| OS / webview | Machine | Build | Parts | fps | Result |
|---|---|---|---|---|---|
| Windows 11, WebView2 158 | Laptop, Intel i5-12450H, Intel UHD integrated GPU (the webview's WebGL2 renderer, see Phase 0 webview check), 144 Hz screen | release, maximised 1936×1048 | 50 | **144** (the screen's refresh limit) | ✅ pass |
| macOS, WKWebView | — | — | — | not run yet | needs a Mac |
| Linux, WebKitGTK | — | — | — | not run yet | needs a Linux machine/VM |

Screenshot: `06 Design/assets/phase-1-perf-50-parts-windows.png`.

Notes:
- The scene renders every frame, so the status-bar fps is the real render rate, capped by the screen's refresh rate.
- All 50 GLB models loaded (no stand-in boxes left, no Problems entries) within about 20 s of opening.
- Not measured: GPU time per frame (headroom above 144), and memory. Both can come later with the Phase 2 profiler.

---

# Speed check: World panel + 50 parts + graphics levels (step 3.10)

Goal from [[Implementation Phases]] 3.10: room model + walking person + day/night + 50 parts.
Targets: **≥60 fps on High** on the dev laptop; **≥30 fps on Low** with Intel UHD 620-class graphics and 8 GB RAM.
Graphics levels are described in ADR-027 ([[Decisions]]).

## How to repeat
1. `node tools/perf/make-world-perf-project.mjs` writes `apps/desktop/perf/world-fifty-parts.cirku` (git-ignored, ~2 MB)
   and `apps/desktop/perf/perf-room.glb`. Contents, all deterministic:
   - a furnished 5 × 5 × 2.6 m room model (walls with a window, bookshelf with 200 books, sofa, table + 4 chairs,
     lamp, 3 plants, a finely tessellated rug): **82 k triangles**, 8 materials, wall/sofa/table colliders;
   - one walking person (ping-pong path across the room, 1.2 m/s);
   - day/night on with a **1-minute day** starting at 06:00;
   - **50 parts**: an Uno wired to a PIR (D2) and a DHT22 (D4, power from ICSP 5V) running a real sketch
     (serial prints motion changes and temperature/humidity every 2 s), plus 47 other library parts in a grid.
2. Build the release app: `npm run build -- --no-bundle`.
3. Open the file: `apps\desktop\src-tauri\target\release\cirku.exe <path>\world-fifty-parts.cirku`.
4. Read the fps in the status bar (hover shows the graphics level; click opens Settings → Graphics).

How it was measured this time: the app window could not be brought to the front (it would have taken over the
owner's screen while they worked), so the release exe was started with
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling"`
and a small CDP script set the level through the graphics store and sampled the status-bar fps every 500 ms
for 8–10 s (after a 4 s settle). The occlusion flags keep the webview rendering at full rate while hidden;
the numbers are the real render rate of the release build, but not measured with the window in front.

## Machine (be honest: this is not a UHD 620 laptop)

| | |
|---|---|
| OS / webview | Windows 11 Home (26300), WebView2 159.0.4402.55 |
| CPU | Intel Core i5-12450H (8 cores) |
| GPU used by the webview | **Intel UHD Graphics (Alder Lake, 48 EU, device 0x46A3)**, ANGLE D3D11 — the laptop also has a GTX 1650, but WebView2 runs on the Intel GPU |
| RAM | 64 GB (not the 8 GB in the target) |
| Screen | 144 Hz, 1920 × 1080; the app window was 1280 × 800 at device pixel ratio 1 |

The Alder Lake 48 EU UHD is roughly twice as fast as a UHD 620 (24 EU, 2017–2019 laptops), so the Low result
below is **not** proof of the UHD 620 target. That still needs a real low-end laptop.

## Results (release build, 2026-12-16)

| View | Simulation | High | Medium (cap 60) | Low (cap 30) |
|---|---|---|---|---|
| Project camera (close, parts + trio) | idle | **104** fps (87–125) | 72 (cap) | 36 (cap) |
| Project camera | running (Uno + PIR + DHT22) | 34 (29–36) | 35 | 30 (23–34) |
| Whole room from above (room, person, parts) | paused | **67** (41–80) | 65 (37–72) | 34 (29–36) |
| Whole room from above | running | 23 (19–25) | 23 | 28 (25–29) |

Simulation speed while running: **0.42–0.51× real time** in the close view, **0.13–0.16×** in the whole-room view.

The caps read 72 and 36 instead of 60 and 30 because the frame limiter skips whole screen frames; on this 144 Hz
screen that is every 2nd and every 4th frame. Without the headroom fix (below) they read 48 and 29.

## Verdict
- **High ≥ 60 fps on the dev laptop: pass with the simulation idle or paused** (104 fps close, 67 fps whole room).
  **Fail while the simulation runs** (23–35 fps). The graphics level hardly changes this.
- **Low ≥ 30 fps on UHD 620 + 8 GB: not measured** (no such machine). On this faster Intel GPU, Low holds its cap
  when idle (34–36) but drops to 28–30 while the simulation runs.
- **The bottleneck while running is the CPU, not graphics.** The AVR emulator runs on the main thread in the same
  `requestAnimationFrame` as rendering, with an 18 ms per-frame budget. A CPU profile with the sim running shows the
  AVR instruction loop (avr8js) and slice bookkeeping taking most of the time; rendering gets what is left, and the
  sim gets at most 18 ms per frame, so both suffer. Bigger views (more to draw) slow the simulation further.
  Moving the simulation loop into a Web Worker (as the stack plan intends) is the real fix; that is outside 3.10 and
  is an open question for Mico.

## Bugs found and fixed during this check
1. **Release app started with a blank window.** `@gltf-transform/functions` → `ndarray-ops` calls `Function(...)`
   when it loads, and the app CSP has no `unsafe-eval`. It was pulled into the main bundle by
   `modelImportClient.ts` (step 3.7) and `partSpecGlb.ts` (step 3.9). Fix: light helpers moved to
   `modelImportShared.ts`, glTF IO to `gltfIO.ts`, and the same-thread fallback loads `modelImport.ts` lazily;
   a unit test guards the imports. Dev mode (`npm run dev`) did not show this.
2. **Bundled Arduino libraries were not found in release builds** (`DHT.h: No such file`). Tauri's
   `resource_dir()` returns `\\?\C:\...`; arduino-cli passes that to gcc as `-I\\?\...`, which gcc cannot read.
   Fix: strip the prefix in `compile.rs` (+ Rust unit test).
3. **Shader programs recompiled every frame while a walking person moved.** The person watcher rebuilt every path
   line and waypoint dot (new materials) when only the position changed: about 55 program links per second and
   ~16% of CPU time. Fix: rebuild paths only when path data changes. fps with the sim running went from ~25 to ~35.
4. **Frame caps landed below their targets on 144 Hz screens** (60 → 48, 30 → 29). Fix: pass the cap × 1.4 to the
   limiter (`resolveFrameLimit`), tested for 60/120/144 Hz.

## Exit gate check (same file, release build)
The sketch compiled offline with the bundled DHT library. With the simulation running, the PIR reported
"Motion: Detected" as the person walked in front of it (target distance 1.5–2.3 m), and the DHT22 temperature
followed the day: 18.0 °C at 06:00 rising to 28.0 °C in the afternoon, then falling again (serial:
`Temp 18.7 C … Temp 28.0 C … Temp 27.0 C`). Screenshot: `06 Design/assets/phase-3-world.png`.

---

# Step 4.0a: simulation in a Web Worker

Change: the emulators, part bridges, world model and circuit solve moved off the render thread into one
Web Worker (ADR-031 in [[Decisions]]). Same project, machine, window size (1280 × 800 @1) and method as
3.10 (hidden release exe, CDP, occlusion flags). The numbers are now taken by a committed script:

1. `node tools/perf/make-world-perf-project.mjs`
2. `npm run build -- --no-bundle`
3. Start `apps\desktop\src-tauri\target\release\cirku.exe <path>\world-fifty-parts.cirku` with
   `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling"`.
4. `node tools/perf/measure-sim-fps.mjs` (stopped, then running; project camera and Top view; High, Medium,
   Low; 4 s settle + 8 s of 500 ms samples each; prints the table below).

**Before** = `origin/main` (13d0f6d) built and measured the same afternoon, right before **after**, so both
saw the same background load. The laptop was busy with other work during both runs (53–71 % total CPU from
browsers, Orca and other agents), so treat the ranges as noisy.

| View | Simulation | High before → after | Medium before → after | Low before → after |
|---|---|---|---|---|
| Project camera | idle | 102 → 102 | 72 → 72 (cap) | 36 → 36 (cap) |
| Project camera | running | **28 (27–30) → 70 (60–76)** | 29 → 65 (46–72) | 32 → 36 (cap) |
| Top view (room, person, parts) | idle | 129 → 135 | 72 → 72 | 36 → 36 |
| Top view | running | **32 (30–33) → 92 (79–114)** | 32 → 72 (cap) | 34 → 36 (cap) |

Simulation speed while running (Uno + PIR + DHT22 + 47 other parts, the perf sketch):

| | before | after |
|---|---|---|
| Project camera | 0.17× (0.14–0.19) | **0.37× (0.26–0.40)** |
| Top view | 0.20× (0.18–0.25) | **0.31× (0.22–0.35)** |
| sim time / wall time over 6 s, read directly | — | 0.36–0.38× |

(3.10 measured 0.42–0.51× close and 0.13–0.16× whole room on a quieter machine; the same-day "before" is the
fair comparison.) The first after-run, earlier the same afternoon, gave 76/87 fps running on High and
0.29–0.40×.

## Verdict (4.0a)
- **High ≥ 60 fps while running: pass** (70 close, 92 top view; before 28–32). Medium and Low now hold their
  caps while running. The render thread no longer waits for the simulation.
- **Sim ≥ 0.9× real time with Uno + PIR + DHT22: not reached** (about 0.3–0.4×, roughly 2× the same-day
  before). The worker is busy 99 % of the time; a CPU profile of the worker shows **~70 % inside avr8js**
  (instruction decode + `cpu.tick` + timers) and ~15 % in the part bridge and solver. The same core stepped
  in Node on this laptop reaches 0.63–0.73× in steady state with the real perf sketch (1.0–1.1× for the first
  2 s after boot), so the emulator itself is the limit; the rest of the gap is the loaded machine and the
  webview. Options are listed as an open question for Mico (see [[Project State]]).
- Bridge change that kept outputs identical but helped: skip `solveCircuit` when the bridge's inputs did not
  change since the last slice (bridge time 593 → 179 ms per 2 s of sim in the Node benchmark).

Checked in the release build and in `npm run dev` over CDP: Run, Pause (sim time frozen), Step (+1 ms),
Resume, Stop (editing unlocked); board L13 LED, live pin readings for all 50 parts, Serial lines
("Temp 27.8 C Humidity 55 %"), walking person moving. Screenshot (release build, running, Low level):
`06 Design/assets/phase-4-sim-worker.png`.

## Re-measure on an idle machine (2026-12-16, not run: the machine never got idle)

Mico chose "re-measure on an idle machine first" before picking an avr8js optimisation or a WASM core. Plan: same
release build (`origin/main` d5defc8, `npm run build -- --no-bundle`), same world project, same
`tools/perf/measure-sim-fps.mjs` over CDP, but only when **background CPU (excluding Cirku) is under about 15 %**,
taken as a 30 s average of `\Processor(_Total)\% Processor Time` right before each run. No other processes were
stopped (only this worker's own build had finished).

Load sampled every 2 minutes for 45 minutes (19:35–20:20 local time, 23 samples, 30 s each, Cirku not running):

| | 30 s average total CPU |
|---|---|
| Lowest | **27 %** (20:08, 20:20) |
| Typical | 28–44 % |
| Highest | 83 % (19:58, another agent's node build + webviews) |

Not one sample got under 15 %. What used the CPU: Docker Desktop (2–8 %), other agents' node and WebView2
processes (up to 10 % and 6 %), Brave, Firefox, VS Code, Orca, Claude sessions, and someone else's Cirku instance
around 20:00. Most of the steady ~25–30 % did not show up under any process this account can read (likely the
Docker/WSL VM `vmmemWSL` and system processes), so it does not go away when the desktop apps are idle.

**Result: no new numbers.** The 4.0a numbers above (0.31–0.37× real time while running, High 70–92 fps) stay the
latest, measured at 53–71 % load. The Node-only benchmark from 4.0a (avr8js alone, 0.63–0.73× steady state on this
laptop) is still the best guess at the ceiling on an idle machine, which is **below 0.9×**. So an idle machine alone
is unlikely to reach the target, and the emulator (option b, optimise avr8js, or c, WASM AVR core) would still be the
limit. To get a clean measurement: quit Docker Desktop (and its WSL VM) and other agents first, then run steps 1–4
of 4.0a; it takes about 5 minutes with the build already done.
