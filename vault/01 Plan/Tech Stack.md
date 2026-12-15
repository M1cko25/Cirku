---
tags: [plan, stack]
updated: 2026-12-15
status: decided — see [[Decisions]] ADR-001 (stack) and ADR-008 (desktop-only)
---
# Tech Stack

Decided by Mico on 2026-12-14: **Tauri + Vue.js + Three.js, Supabase for backend and storage.**
On 2026-12-15 Mico made Cirku **desktop-only** and kept the same stack (ADR-008). The Vue UI now runs
only inside the Tauri webview; there is no web build or web hosting.

## Frontend (inside the Tauri webview)
| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict) | Rust in Tauri and later WASM hot paths |
| Framework | Vue 3 (Composition API, `<script setup>`) + Vite | Vite is the dev server and bundler for the webview |
| State | Pinia | Editor/UI state only; simulation state lives in sim-core workers |
| Routing | Vue Router | |
| 3D | Three.js via **TresJS** (`@tresjs/core` v5, `@tresjs/cientos` helpers) | Declarative Vue components over Three.js; drop to raw Three.js for hot paths |
| Physics / raycast | Rapier (`@dimforge/rapier3d-compat`, WASM) | Snapping, collisions, line of sight for WiFi |
| 2D wiring view | Vue Flow (`@vue-flow/core`) or custom SVG | Spike both in Phase 0.8 |
| Code editor | Monaco (`monaco-editor`) | clangd/pyright later |
| Terminal (Pi boards) | xterm.js | Pretend Pi shell at script level; real serial console of QEMU later |
| Python (Pi boards, script level) | Pyodide in a Web Worker | Cirku shims for RPi.GPIO, gpiozero, smbus/smbus2, spidev, pyserial. Sandboxed, starts fast, deterministic |
| Styling / UI kit | Tailwind CSS + a headless kit (shadcn-vue or PrimeVue unstyled) | Pick in Phase 0 |
| Workers | Web Workers + Comlink | One worker per MCU / Pi, one for network/cloud/env |
| Emulators | avr8js (Uno), rp2040js (Pico), Cirku HAL for ESP32, Pyodide for Pi | QEMU (ESP32, full Pi OS) later as sidecars |
| Tests | Vitest (unit, headless sim), WebdriverIO + `tauri-driver` (app e2e), `cargo test` (Rust) | `tauri-driver` covers Windows and Linux; macOS checked by hand |

**WebGL2 first** (all three system webviews support it); WebGPU later where the webview supports it.
System webviews differ: WebView2 (Windows, Chromium), WKWebView (macOS), WebKitGTK (Linux). Test all three from 0.9.

## Desktop shell: Tauri 2
| Need | How |
|---|---|
| Open/save project files, autosave, recent files | `@tauri-apps/plugin-fs`, `plugin-dialog`, `plugin-store`; app data folder |
| **Local compile** | `arduino-cli` shipped as a Tauri **sidecar** (`plugin-shell`); the AVR core is **bundled** in the installer (ADR-009, [[bundle-arduino-toolchain]]); RP2040 and ESP32 cores install on first use into the app data folder through a toolchain manager. ESP32 HAL sketches compile with a bundled clang (wasi-sdk) to WASM |
| Supabase sign-in | PKCE in the system browser, back into the app through `plugin-deep-link` (`cirku://auth-callback`) |
| Share links | `cirku://open/<slug>` deep link; the https share URL lands on a small page that opens the app or offers the download |
| Local MCP server | `cirku-mcp` sidecar speaking stdio to Claude Desktop / Claude Code, bridged to the running app over a local socket with a per-session token |
| Updates | `plugin-updater` with a signed update feed |
| USB serial to real boards (later) | Rust `serialport` crate behind a Tauri command |
| Full Linux boards (later) | `qemu-system-aarch64` sidecar (`virt` machine, Cirku Debian guest, gpio-sim bridge); see [[Linux Board Simulation]] and ADR-007 |

GPL tools (arduino-cli, QEMU) run only as **separate processes**, never linked into the app (see [[Open Questions]] 2).

## Backend: Supabase
| Need | Supabase feature |
|---|---|
| Accounts | Supabase Auth (email + GitHub + Google OAuth), PKCE with a deep link back into Tauri |
| Projects, versions, shares, parts | Postgres with **Row Level Security** on every table |
| 3D models, thumbnails, custom parts | Supabase Storage buckets (`models`, `thumbnails`, `parts`), RLS policies per owner |
| AI proxy, share links | Edge Functions (Deno/TS) |
| Live collaboration, presence (post-MVP) | Supabase Realtime |
| Local dev | Supabase CLI (`supabase start`), migrations in `supabase/migrations` |

No compile service, compile queue or `builds` bucket: compiling is local (ADR-008). Firmware builds
stay on the user's PC; a project stores source, and a build can be re-made from it.

Secrets: only the anon/publishable key ships in the app. Service-role key lives in Edge Function secrets only.

## Tooling
npm workspaces (ADR-011; Turborepo optional), ESLint + Prettier, `vue-tsc`, GitHub Actions (lint, test,
Tauri builds and installers for Windows/macOS/Linux, code signing in release jobs), Changesets later.

## Why this works
- Vue + TresJS gives the same declarative-3D benefit we planned with React Three Fiber.
- Tauri keeps installers small, uses the system webview, and gives a Rust side for files, serial, sidecars and local toolchains, which a desktop-only app leans on heavily.
- Supabase removes most backend work (auth, DB, storage, functions); with compile now local there is no custom server at all.
