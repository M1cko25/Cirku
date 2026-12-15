---
tags: [research, performance, phase-1]
updated: 2026-12-15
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
