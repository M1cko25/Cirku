---
name: bundle-arduino-toolchain
description: Use when setting up, updating or debugging how Cirku ships arduino-cli and the AVR core (Uno, Nano, Mega) inside the desktop installer, and how other cores download on first use.
tags: [skill, desktop, compile, ci]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: draft
---
# bundle-arduino-toolchain

How Cirku ships a working Arduino compiler in the installer ([[Decisions]] ADR-009): `arduino-cli` as a
Tauri sidecar, the `arduino:avr` core pre-installed at build time and bundled as a resource, copied to a
writable folder on first launch. ESP32 and RP2040 cores download on first use. Steps 2.10, 2.11, 7.8 in
[[Implementation Phases]]. Docs checked 2026-12-15: https://v2.tauri.app/develop/sidecar ,
https://docs.arduino.cc/arduino-cli/configuration

## 1. Pin versions (one file)
`apps/desktop/toolchains.json`: arduino-cli version + SHA-256 per OS/arch, `arduino:avr` version
(e.g. `1.8.6`), and the extra index URLs (ESP32: `https://espressif.github.io/arduino-esp32/package_esp32_index.json`,
Pico: `https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json`).
Bump versions only here; CI and the app read it.

## 2. Build-time prefetch script
`apps/desktop/scripts/prefetch-toolchains.mjs` (Node, runs before `tauri build` and once before `tauri dev`):
1. Get the target triple: `rustc --print host-tuple` (or `TAURI_ENV_TARGET_TRIPLE` / the `--target` you build for).
2. Download the pinned arduino-cli archive from the official GitHub release, check its SHA-256, unpack, and
   save it as `src-tauri/binaries/arduino-cli-<triple>` (`.exe` after the triple on Windows).
3. Write a temp config `build/arduino-cli.yaml` with `directories.data: src-tauri/resources/arduino-data`,
   `directories.downloads: build/arduino-staging` (not bundled), `directories.user: build/arduino-user`.
4. Run with that `--config-file`: `core update-index`, then `core install arduino:avr@<pinned>`.
5. Delete `staging/` leftovers inside `arduino-data` if any, write `arduino-data/cirku-bundle.json`
   (`{ "avr": "<version>", "cli": "<version>" }`).
6. Smoke test: `arduino-cli --config-file build/arduino-cli.yaml compile --fqbn arduino:avr:uno fixtures/Blink`
   must pass. Fail the build if not.
Skip steps 2–6 when `cirku-bundle.json` already matches `toolchains.json` (cache in CI too).
`src-tauri/binaries/` and `src-tauri/resources/arduino-data/` are git-ignored.

## 3. tauri.conf.json
```json
"bundle": {
  "externalBin": ["binaries/arduino-cli"],
  "resources": { "resources/arduino-data/": "arduino-data/" }
}
```
Add `tauri-plugin-shell`. Call the sidecar from Rust only, so no JS shell permission is needed.

## 4. Runtime (Rust, `src-tauri/src/commands/compile.rs`)
1. **First launch / after an update:** bundled resources are read-only (Program Files, the .app bundle,
   the AppImage), and arduino-cli writes to its data folder. So compare
   `resource_dir()/arduino-data/cirku-bundle.json` with `app_data_dir()/toolchains/arduino-data/cirku-bundle.json`;
   if they differ, copy the folder in a background task with a progress event to the UI (`toolchain://progress`).
   Leave other installed cores (esp32, rp2040) in place.
2. Write `app_data_dir()/toolchains/arduino-cli.yaml` each start: `directories.data` = the copied folder,
   `directories.downloads` = `app_cache_dir()/arduino-downloads`, `directories.user` =
   `app_data_dir()/toolchains/arduino-user`, `board_manager.additional_urls` = the URLs from step 1,
   `network.connection_timeout: 30s`.
3. Compile: `app.shell().sidecar("arduino-cli")?.args(["--config-file", cfg, "compile", "--fqbn", fqbn,
   "--build-path", build_dir, "--format", "json", sketch_dir]).output().await`; parse the JSON for
   diagnostics (Monaco markers) and the .hex path. Build dirs live under `app_cache_dir()/builds/<source-hash>`.
4. **Other boards:** when an ESP32 or Pico board is first compiled, the toolchain manager (2.11) asks, then
   runs `core update-index` + `core install esp32:esp32` / `rp2040:rp2040` with progress. Needs internet once.
5. Offline: AVR compile never touches the network. Don't run `update-index` on start; only when the user
   installs or updates a core.

## 5. CI (GitHub Actions)
Matrix `windows-latest`, `macos-latest` (build `aarch64-apple-darwin` and `x86_64-apple-darwin`, or universal),
`ubuntu-22.04`. Steps: checkout → Node (npm) + Rust → cache `src-tauri/resources/arduino-data` and `binaries` keyed
on `toolchains.json` + triple → `node scripts/prefetch-toolchains.mjs` → `npm run build` → upload
installers. Universal macOS needs both arduino-cli binaries merged with `lipo`; the AVR core is downloaded
per host arch, so build each arch on its own runner (or ship two macOS builds).

## Gotchas
- **Size:** the AVR toolchain (avr-gcc, avrdude) is roughly 100–200 MB unpacked per OS; record the real
  installer size per OS in the Handoff Log. If install time or file count hurts, ship `arduino-data` as one
  archive and unpack it in step 4.1 instead of copying.
- **macOS signing:** notarization needs every Mach-O file signed, including the avr-gcc tools inside
  `arduino-data`, with hardened runtime. Sign them in CI before `tauri build` signs the app.
- **Licences:** arduino-cli, avr-gcc and avrdude are GPL. Run them as separate processes (never link), ship
  their licence texts and a source link in the app's "Licences" screen.
- Never let the frontend pass raw args to arduino-cli; build them in Rust from validated inputs.
