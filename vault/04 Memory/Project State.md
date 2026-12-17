---
tags: [memory, state]
updated: 2026-12-17
---
# Project State

> Overwrite this page at the end of every session (see [[end-session-handoff]]).

## Current phase
**Phase 5 — Networked IoT and Linux boards: all steps 5.1–5.11 done** on branch `phase-5/screens` (pushed; contains `phase-5/engine`, which is merged to `main` as PR #27). **The Phase 5 exit gate passes in the desktop app** (live dashboard) and headless. Waiting for Mico's review of `phase-5/screens` and the questions below. Phase 4 is complete (PRs #19–#25).

## Last session
2026-12-17 — Claude (Opus 5.5), Orca worker: **Phase 5 Stage B (screens)** on `phase-5/screens`. ADR-052.
- **Screens ([[Network and Dashboard v1]], "As built" with 12 screenshots `06 Design/assets/phase-5-*.png`):** NETWORK rail panel (routers, devices, broker topics, Publish), router inspector (SSID/password editable), range rings and signal lines in 3D, Network block with Disconnect in the board inspector, packet inspector tab "Network", Dashboard view (gauge, line chart, switch, value tile; saved in the project; Split with 3D), router Outage now/timed, Pi Python tab with file list, Terminal tab (xterm.js shell, `nano`, `python3`, `pip`).
- **ESP32 HAL compile in the app (5.2):** trimmed Zig 0.17.1 bundled (225.5 MB unpacked), provisional (ADR-052).
- **Fixes found by running the real app:** guest workers never started in WebView2 (now a blob trampoline + async boot); paho `loop_start` did not reconnect after an outage; ERC false positive for a relay IN on a Pi GPIO; a real 5 V → 3.3 V hazard in the demo (now a divider on a breadboard, and UART links pass one series resistor); range rings ~1 px; CSP blocked GLTF blob textures; bottom panel label overlap.
- **Exit gate in the app:** demo `apps/desktop/perf/phase5-demo.cirku` (`node tools/demo/make-phase5-demo.mjs`): ESP32 HAL, Uno and Pico publish to the live dashboard; Pi 4 gpiozero button → relay → `home/relay` → dashboard switch; outage and recovery. 10-device gate `npm run test:perf`: 2.96×.
- **Checked:** lint, format:check, typecheck, `npm test` (106 files, 558 tests), test:perf, cargo check, debug app build.

## Next step
1. Mico: review `phase-5/screens` (open a PR to `main`), answer the questions below.
2. Fix the Pico compile on long user paths (below) — pick where the arduino data folder goes.
3. Then Phase 6 (AI) per [[Implementation Phases]].

## Questions for Mico (Phase 5)
- **Zig bundled in the installer** (≈ 225 MB unpacked, ≈ 100 MB compressed) so ESP32 HAL Compile works offline — keep, or download on first use like the cores (ADR-046/052)?
  - Coordinator recommends **first-use download** through the toolchain manager. Not switched yet (paused 2026-12-17, it is a bigger change): Rust needs an HTTP client with progress, sha256 check (sha2 already there), zip + tar.xz unpacking and the ZIG_KEEP trim ported from `prefetch-toolchains.mjs` (new crates, e.g. ureq/rustls, zip, tar, lzma-rs: all MIT/Apache); install/list/remove commands; an "ESP32 compiler (~100 MB)" entry in Settings → Compilers and the first-compile Download prompt; mock platform + tests; release bundle drops `resources/zig`. The compile wiring (9c1177b) stays: only where `zig` is found changes.
- **CI release build** must run `prefetch-toolchains.mjs` (and could cache `src-tauri/resources/zig`); `ci.yml` was not changed (not allowed). OK to add?
- **macOS**: the bundled Zig binaries need signing/notarising; **Linux** not tried.
- **Pico compile fails when the app data path is long** (this machine: `C:\Users\Irish Jane Alvarez\AppData\Roaming\io.github.m1cko25.cirku\toolchains\arduino-data\…`): arduino-pico's gcc can't open `bits/c++config.h` once its un-normalised include path passes Windows' 260-char limit (works at ≤ ~109 chars of prefix). Fix = move the arduino data folder to a short path (e.g. `%LOCALAPPDATA%\Cirku\ad`) with a one-time move of installed cores. OK to do that?
- `pip install` ignores version pins (newest pure wheel); `input()` in Pi programs gets no keyboard input; the shell has no pipes. Fine for Phase 5?
- Outage and Publish open inline in the panel, not as popovers; dashboard widgets may overlap. OK?
- Range rings use real radio ranges (≈ 12 m / 58 m at 20 dBm) and don't fit the camera's zoom-out; show them clamped, or keep?
- Scenes with Unos plus busy ESP32 loops run below real time (demo 0.3–0.9×). Worth an AVR speed step (lazy timers, ADR-040) before Phase 6?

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

## Known gaps (Phase 5)
- AVR boards cost ~0.9 s wall per simulated second each (avr8js); busy-polling ESP32 `loop()`s cost a host round trip per 1 ms slice. The demo (ESP32 + Uno + Pico + Pi) runs at 0.3–0.9×.
- Pico compile in the app fails on long app-data paths (question above); the in-app gate used the prebuilt fixture `packages/emulators/src/fixtures/gate/pico-sensor.uf2`.
- Changing a router's Transmit power while running moves the rings but not the running radio (next Run).
- ESP32 HAL: no PWM/LEDC, `attachInterrupt`, FreeRTOS, BLE or TLS. Router has no LEDs.
- Walls weakening Wi-Fi checked headless only.

## Known gaps (Phase 4)
- Sim speed measured on the busy dev laptop only (26–31 % background); not on the UHD 620 laptop or macOS/Linux. More boards or busier sketches may drop below real time; next lever is lazy avr8js timers (ADR-040).
- To check: every board's part bridge steps every interactive part of the project (3× the part work with 3 boards), and part visuals are merged with the last board's bridge winning. Not changed (outputs had to stay identical).
- Edited custom parts are not re-uploaded automatically. Unused model files in storage are not cleaned up.
- Unlisted parts can be listed by someone who knows the owner's user id (they are readable by id by design).
- `tauri dev` registers `cirku://` to the dev build in HKCU (Windows); an installed build re-registers it.

## Branches / repos
- https://github.com/M1cko25/Cirku (public). **SHA-256 object format**: a local `git init` must use `--object-format=sha256`.
- Merged into `main`: Phase 0 (PR #1), Phase 1 (PRs #3, #4, #5, #7, #8), Phase 2 (PRs #10, #11, #15), Phase 3 plan (PR #13), Phase 3 (PR #14), bench supply (PR #17), power input fix (PR #18), Phase 4 plan (13d0f6d), sim worker 4.0a/4.0b (PR #19), accounts and cloud 4.1–4.9 (PR #20), sign-out confirmation (PR #21), storage cleanup (PR #22), Phase 5 engine (PR #27, `phase-5/engine`).
- `phase-4/sim-speed`: 4.0a sim speed (ADR-041), from `main` b9b9037 (`main` 1c6468c merged in), pushed; PR to `main` waiting for Mico.
- `phase-4/sim-remeasure` (idle re-measure note, not merged) is superseded by `phase-4/sim-speed`'s numbers.
- `phase-5/screens`: Phase 5 Stage B (screens, ADR-052) on top of `phase-5/engine`, `main` d043f9e merged in; worktree `orca/workspaces/Cirku/phase5-screens`; pushed, PR to `main` waiting for Mico.
