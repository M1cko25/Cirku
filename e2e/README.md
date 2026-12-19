# Cirku app end-to-end tests (Phase 7.4, ADR-076)

WebdriverIO drives the **real built app** through `tauri-driver`. Windows and Linux only
(`tauri-driver` has no macOS support), so macOS has the manual checklist below.
This folder is **not** an npm workspace: it installs on its own, and CI does it.

## In CI (nothing to do)

`.github/workflows/ci.yml` job `e2e` installs `tauri-driver` (and `msedgedriver` on Windows, or
`webkitgtk-webdriver (webkit2gtk-driver on older Ubuntu)` + `xvfb` on Linux) **on the runner only**, builds the app and runs the specs.

## Locally (optional, installs tools on your PC: only if you want to)

1. Build the app: `npm run build -- --no-bundle` (needs the toolchain prefetch first).
2. `cargo install tauri-driver --locked` (goes to `~/.cargo/bin`).
3. Windows: the WebView2 driver must match your Edge version. Install the helper
   `cargo install --git https://github.com/chippers/msedgedriver-tool`, run `msedgedriver-tool`
   (downloads `msedgedriver.exe` into the current folder) and set `EDGE_DRIVER` to its path.
   Linux: `sudo apt install webkitgtk-webdriver (webkit2gtk-driver on older Ubuntu) xvfb`, then run with `xvfb-run`.
4. `cd e2e && npm install && npm test`.

`CIRKU_APP` points the tests at another binary; `TAURI_DRIVER` at another `tauri-driver`.

## Specs

`specs/main-flows.e2e.mjs`: open the app, place a board and a part, pick the Wire tool, compile,
run/stop. Dragging a wire between two holes is not driven through WebDriver (canvas); wiring
results are covered by the headless simulation tests.

## Manual macOS checklist (before each release)

- Install the `.dmg`, first launch shows the splash, then the editor; no Gatekeeper warning.
- Place a board, wire an LED, Compile, Run: the LED blinks.
- Open and save a `.cirku` file; double-click a `.cirku` file in Finder.
- ESP32 compile downloads Zig and builds; the un-notarised Zig runs from app data.
- Quit and relaunch: the toolchain is not unpacked again.
