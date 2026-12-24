# How Cirku fits together

A short tour for contributors. The full version, with the reasons, is in the vault:
[Architecture](<../vault/01 Plan/Architecture.md>), [Tech Stack](<../vault/01 Plan/Tech Stack.md>) and
[Decisions](<../vault/04 Memory/Decisions.md>).

Cirku is a desktop app. The screens are a Vue app inside a [Tauri](https://tauri.app) window, and a small Rust part does what a web page
can't: files, compilers, USB. The simulation runs on the user's computer. There is a server (Supabase) only for accounts, cloud saves,
share links and the marketplace, and the app works without it.

## From a click to a blinking LED

```
screens (Vue) ──command──▶ project-api ──▶ the project (project-format)
                                              │ Run
                                              ▼
Rust: arduino-cli ──compiled code──▶ simulation worker ──pins, serial, network──▶ screens and 3D view
                                     sim-core + emulators + part behaviours
```

1. Placing a part or a wire is a **command** in `packages/project-api`. It changes the project and can be undone. AI apps connected over
   MCP use the same commands.
2. **Compile** sends the sketch to `arduino-cli` through Rust. Nothing is compiled in the cloud. Raspberry Pi boards run Python and skip
   this step.
3. **Run** starts the simulation in a Web Worker. An emulator runs the compiled code, `sim-core` works out the voltages and passes events
   on, and each part has a behaviour that reads and drives its pins.
4. The worker sends the results back, and the 3D view and the panels show them.

There is one virtual clock. The simulation never asks for the real time, so a run with the same seed gives the same result.

## Where to look

| You want to change | Look in |
| --- | --- |
| Panels, menus, dialogs | `apps/desktop/src/components`, with their state in `stores` |
| The 3D view | `packages/scene` |
| A part: pins, model, behaviour | `packages/parts` |
| Voltages, network, time | `packages/sim-core` |
| How a board runs code | `packages/emulators`, `packages/esp32-hal` |
| How a project becomes a running simulation | `apps/desktop/src/sim` |
| The project file | `packages/project-format` |
| Commands and the AI connection | `packages/project-api`, `apps/desktop/src-tauri/mcp-link` |
| Files, compilers, USB | `apps/desktop/src-tauri/src/commands` |
| Accounts, cloud, marketplace rules | `supabase/migrations`, `apps/desktop/src/services/cloud` and `services/market` |
| The page behind a share link | `apps/share-page` |

## The vault

`vault/` holds the plan, the designs and every decision with its reason (`ADR-…`). Open it in Obsidian or read it as plain Markdown. Start at
[00 Home](<../vault/00 Home.md>). When code looks odd, search [Decisions](<../vault/04 Memory/Decisions.md>) for its name first.
