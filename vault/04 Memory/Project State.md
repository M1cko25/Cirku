---
tags: [memory, state]
updated: 2026-12-17
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 5 — Networked IoT and Linux boards, Stage A (engine, no screens)** on branch `phase-5/engine` (pushed). Steps 5.1, 5.3, 5.4, 5.8, 5.10, 5.11 done; 5.2 done except the compiler sidecar. **Headless Phase 5 exit gate passes** (ADR-051). Mico approved [[Network and Dashboard v1]] on 2026-12-17 ("yup good"); Stage B (screens) is in progress on `phase-5/screens`. Phase 4 is complete (PRs #19–#25).

## Last session
2026-12-17 — Claude (Opus 5.5), Orca worker: **Phase 5 Stage A** on `phase-5/engine`. ADR-044 to ADR-047, ADR-050, ADR-051.
- **Pico (5.1):** rp2040js 1.4.4 behind a shared `McuEmulator` interface, Cirku clean-room boot ROM (the official one is not GPL-compatible), `.uf2` from arduino-cli; arduino-pico 3.9.5 pinned (~210 MB on first use). Headless Blink passes.
- **Network (5.3, 5.4):** seeded `NetworkModel`, `MqttBroker`, `HttpMockServer` in sim-core; new `wifi_router` part (category `network`, 3D model) becomes an access point in `SimSessionCore`.
- **Guest boards (ADR-045):** ESP32 HAL and Pi run in their own worker in lockstep with the simulation over a SharedArrayBuffer.
- **ESP32 HAL (5.2):** `packages/esp32-hal` (Arduino/WiFi/PubSubClient/HTTPClient/Wire in C++) compiled to wasm32-wasi; runtime `esp32/halGuest.ts`. Fixture `hal-mqtt.wasm` built with a scratch Zig.
- **Pi Tier 1 (5.8, 5.10, 5.11):** Pyodide 314.0.8 bundled (13.4 MB, served from `/pyodide/` by a Vite plugin), RPi.GPIO / gpiozero / smbus / spidev / serial / socket / paho-mqtt / requests shims; Pi 4/5 ERC.
- **Gates (headless, `apps/desktop/src/sim/simSessionCore.network.test.ts`):** ESP32 sketch ↔ Pi paho-mqtt through the broker over the network model; 10-board networked scene (5 ESP32, 3 Pi, 2 Pico) at **1.23–1.25×** real time on the 12-thread dev laptop (`npm run test:perf`). Pico Blink and gpiozero blink + button in their own tests.
- **Exit gate (headless, `simSessionCore.gate.test.ts`):** an ESP32 HAL gateway, a Pico and an Uno publish sensor data over MQTT (the Uno over a serial wire to the ESP32's RX2, the Pico to the Pi's GPIO15); a Pi 4 gpiozero script reads a button, drives a relay module and forwards MQTT; a publish from the app (what a dashboard switch sends) switches the relay through the Pi. The live dashboard itself is a Stage B screen.

## Next step
1. Mico: answer the Stage A questions below, review `phase-5/engine`.
2. Mico: approve or change [[Network and Dashboard v1]]; then Stage B (5.5–5.7, 5.9, network/router/dashboard/terminal UI).
3. Then: the ESP32 compiler sidecar per Mico's choice in `prefetch-toolchains.mjs` / toolchain manager, and Compile for `esp32-hal` boards.

## Stage A questions for Mico
- ESP32 compiler: Zig 0.17.1 (100 MB Windows download, on first use) or trimmed wasi-sdk (674 MB full on Windows), or bundle Zig in the installer (ADR-046)?
- SharedArrayBuffer in the app needs cross-origin isolation (COOP/COEP) in the Tauri webview; OK to add the headers (checked headless in Node only so far)?
- arduino-pico pinned at 3.9.5 (ADR-044): OK, or newest?
- Router SSID/password editing: text fields in the properties panel now, or wait for the Network screens?

## Mico's setup for the cloud project (from [[Accounts and Cloud v1]], ADR-033 to ADR-038)
- **Supabase dashboard → Authentication → URL Configuration:** add `cirku://auth-callback` to Redirect URLs.
- **GitHub OAuth app** (GitHub → Settings → Developer settings → OAuth Apps → New): homepage any Cirku URL; callback `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Authentication → Providers → GitHub, and enable it.
- **Google OAuth client** (Google Cloud Console → APIs & Services: OAuth consent screen, then Credentials → OAuth client ID → Web application): authorised redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID + secret in Supabase → Providers → Google, and enable it.
- For local OAuth testing only: register `http://127.0.0.1:54321/auth/v1/callback` too and put the IDs/secrets in the git-ignored env as `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID/SECRET` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/SECRET`, then set `enabled: true` in `supabase/config.jsonc`.
- **Done 2026-12-16 (Mico: "push it to Supabase"):** all 8 migrations applied to the cloud project; Edge Functions `share` (no JWT) and `delete-account` deployed. Checked: signed-out reads of `projects` are denied; `share` answers 404 for an unknown slug.
- Host `apps/share-page/` (`npm run build -w @cirku/share-page`, any static host) and set `VITE_SHARE_BASE_URL` (e.g. `https://<host>/p/`) in the app build env; the page needs the same Supabase URL + publishable key, and the host must serve `index.html` for `/p/*`. Download buttons point at GitHub Releases latest.
- Confirm the placeholder limits in `cirku_limits()` (ADR-038).

## Blockers / waiting on Mico
- Cloud setup above. Limits are placeholders.
- Regulator choice to confirm: below dropout the output **follows IN − dropout** instead of switching off.
- Bench supply choices from 3.11 still open: wheel step sizes, running changes kept on Stop, amber OUTPUT light, no badge when off.
- **UHD 620 + 8 GB target not measured** (needs a real low-end laptop).
- **Script behaviours** in custom parts are still inert (ADR-026).
- GitHub settings: `main` protection, secret scanning + push protection (0.1).
- macOS/Linux 50-part perf checks (1.8) and OS installer double-click `.cirku` (1.6).
- Four product questions in [[Open Questions]], code signing, wave 5 review ([[3D Assets Wave 5]]), guest image in [[Linux Board Simulation]], ADR-006 defaults.

## Known gaps (Phase 5 Stage A)
- AVR boards cost ~0.9 s wall per simulated second each (avr8js); a scene with 3+ Unos/Nanos falls below real time. Not in the 10-device gate (ADR-050).
- Guest boards need SharedArrayBuffer: the app's webview must be cross-origin isolated (not done; Vite build works, not run in the Tauri app).
- ESP32 HAL: no PWM/LEDC, `attachInterrupt`, FreeRTOS, BLE or TLS; Compile does not build HAL sketches yet (no compiler bundled).
- Router has no LEDs/behaviour beyond being an access point.

## Known gaps (Phase 4)
- Sim speed measured on the busy dev laptop only (26–31 % background); not on the UHD 620 laptop or macOS/Linux. More boards or busier sketches may drop below real time; next lever is lazy avr8js timers (ADR-040).
- To check: every board's part bridge steps every interactive part of the project (3× the part work with 3 boards), and part visuals are merged with the last board's bridge winning. Not changed (outputs had to stay identical).
- Edited custom parts are not re-uploaded automatically. Unused model files in storage are not cleaned up.
- Unlisted parts can be listed by someone who knows the owner's user id (they are readable by id by design).
- `tauri dev` registers `cirku://` to the dev build in HKCU (Windows); an installed build re-registers it.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d), sim worker 4.0a/4.0b (PR #19), accounts and cloud 4.1–4.9 (PR #20), sign-out confirmation (PR #21), storage cleanup (PR #22).
- `phase-4/sim-speed`: 4.0a sim speed (ADR-041), from `main` b9b9037 (`main` 1c6468c merged in), pushed; PR to `main` waiting for Mico.
- `phase-4/sim-remeasure` (idle re-measure note, not merged) is superseded by `phase-4/sim-speed`'s numbers.
