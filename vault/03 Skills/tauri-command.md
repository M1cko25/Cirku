---
name: tauri-command
description: Use when adding a native Cirku capability (files, serial, local compiler, sidecars, local MCP) in Tauri's Rust side.
---
# tauri-command

1. Prefer an official Tauri plugin first (fs, dialog, shell for sidecars, deep-link, updater, store). Only write Rust when no plugin fits. External tools (arduino-cli, qemu) run as sidecars declared in `tauri.conf.json` `bundle.externalBin`, never linked in.
2. Add the command in `apps/desktop/src-tauri/src/commands/<area>.rs`: `#[tauri::command] async fn name(...) -> Result<T, String>`; register in `lib.rs` `invoke_handler`.
3. Grant the minimum permission in `src-tauri/capabilities/*.json`.
4. Frontend: wrap in `packages/ui/src/platform/desktop.ts`; add a fake in `platform/mock.ts` for Vitest. Components call `usePlatform()`, never `invoke` directly. (Cirku is desktop-only, ADR-008: no web fallback.)
5. Test on Windows (WebView2) at minimum; note macOS/Linux status in the Handoff Log.
6. `cargo test` for pure Rust logic; `cargo clippy -- -D warnings` clean.
