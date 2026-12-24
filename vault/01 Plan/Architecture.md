---
tags: [plan, architecture]
updated: 2026-12-15
---
# Architecture

Cirku is a **desktop app** (Tauri 2) whose UI is a Vue 3 + TypeScript app in the system webview
([[Decisions]] ADR-008). The **simulation and compiling run on the user's machine** (Web Workers / WASM
for the sim, toolchain sidecars for compile), so it works offline after setup and costs nothing on the
server. Supabase handles accounts, cloud save, sharing and AI calls. Stack details: [[Tech Stack]].

## Monorepo layout (npm workspaces, ADR-011)
```
Cirku/
  AGENTS.md, CLAUDE.md        agent entry points
  vault/                      this Obsidian vault (docs, skills, memory)
  apps/
    desktop/                  Vue 3 + Vite frontend (runs in the Tauri webview)
      src-tauri/              Tauri 2 Rust shell: commands, capabilities, sidecar config
    share-page/               static share landing page (Phase 4.6, not deployed)
  packages/
    ui/                       shared Vue components, panels, 2D wiring canvas, platform layer
    scene/                    TresJS / Three.js scene components, model loading, snapping
    sim-core/                 scheduler, event bus, circuit/net solver, network, env (NO Vue/DOM)
    emulators/                avr8js, rp2040js wrappers, ESP32 HAL runtime, Pi script runtime (Pyodide + GPIO shims)
    parts/                    part definitions (JSON) + behaviour scripts + part SDK + GLB models
    project-format/           versioned JSON schema (zod) for a project file
    project-api/              typed commands shared by the UI, assistant and MCP server
    supabase-client/          typed Supabase client, generated DB types, storage helpers
  crates/
    cirku-mcp/                local MCP server binary (stdio), shipped as a Tauri sidecar
  supabase/
    migrations/               SQL migrations (tables, RLS, buckets)
    functions/                Edge Functions: share, delete-account, storage-cleanup (ai-proxy in Phase 6)
    tests/                    RLS tests against the local stack (npm run test:rls)
  tools/blender/              part model pipeline (see [[3D Asset Plan]])
  assets-src/                 .blend sources (Git LFS)
```
Sidecar binaries (arduino-cli, later qemu-system-aarch64) are fetched by a build script into
`apps/desktop/src-tauri/binaries/` per target triple; they are not committed.

## Data flow
```
Vue UI (Pinia) ──commands──▶ project-api ──▶ project document (project-format)
      │                                   └──▶ sim-core (workers) ──events──▶ UI panels / 3D scene
      ├── platform layer ──invoke──▶ Tauri (Rust) ──▶ files · toolchain sidecars · serial · deep links
      └── supabase-client ──▶ Auth / Postgres / Storage / Edge Functions
Outside AI ──MCP (stdio)──▶ cirku-mcp sidecar ──local socket──▶ running app ──▶ project-api (same commands)
```

## Compile (local)
1. User presses Compile → Tauri command runs the `arduino-cli` sidecar with the board's FQBN in a temp
   build folder inside the app data folder.
2. The AVR core (Uno, Nano, Mega) ships **inside the installer** and is copied to the app data folder on
   first launch (ADR-009, [[bundle-arduino-toolchain]]). A **toolchain manager** downloads RP2040 and ESP32
   cores the first time those boards are used, with size and progress; offline afterwards.
3. Errors are parsed into Monaco markers; the .hex/.uf2 goes straight to the emulator worker.
4. ESP32 in HAL mode: the sketch is compiled with a bundled clang (wasi-sdk) against the Cirku HAL into
   WASM that runs in a worker.
Builds are cached by source hash locally; nothing is uploaded.

## Simulation engine
Discrete-event simulator with **one virtual clock**; layers talk only through typed events.

| Layer | Fidelity | Runs as |
|---|---|---|
| MCU | Instruction-accurate CPU + GPIO, timers, UART, I2C, SPI, ADC, PWM | One worker per board (avr8js, rp2040js); ESP32 via HAL mode at MVP |
| Linux board (Pi 4/5) | Script level at MVP; full OS later | Pyodide worker per Pi (see below); later a QEMU sidecar |
| Circuit | Digital logic + simple analog (dividers, pull-ups, PWM averaging) | Net solver in sim-core |
| Component | Sensor/actuator behaviour models | Part scripts (TS/WASM) |
| Network | WiFi association, IP, TCP/UDP, MQTT, HTTP | Event model; latency/loss/range from 3D distance and wall materials |
| Cloud | MQTT broker, rules, time-series, dashboards | Worker; optional bridge to a real broker |
| Environment | Fields (temp, light, humidity, gas, soil) and agents | 10–60 Hz; sensors sample at their 3D position |

- **Time:** MCUs run in slices (e.g. 1 ms sim time) and sync at slice ends. Speed: real-time, slow, pause, step, fast-forward; skip idle cycles when firmware sleeps.
- **Determinism:** every run is seeded; same project + scenario = same result (CI and AI debugging rely on this). Pi level 2 (QEMU) is the exception and is labelled non-deterministic.
- **ESP32:** MVP = Cirku HAL (sketch compiled against a HAL that maps WiFi/MQTT/GPIO to sim events; labelled "behavioural"). Later = Espressif QEMU fork as a sidecar process (GPL, kept out of process).
- **Fidelity labels** on every part: logic-level / behavioural / cycle-accurate / full-OS (Pi Tier 2).

## Linux boards
Raspberry Pi 4 and Pi 5 are simulated at two levels ([[Decisions]] ADR-007). Full design: [[Linux Board Simulation]].

**Level 1, script level (MVP, Phase 5).** The user writes Python with the usual Pi libraries. It runs in
Pyodide in a worker. Cirku provides its own `RPi.GPIO`, `gpiozero`, `smbus`/`smbus2`, `spidev` and
`serial` modules that read and drive the same sim-core pins and buses as the Arduino parts, so a DHT22
or relay works the same on a Pi. A pretend shell in an xterm.js terminal (`ls`, `cd`, `cat`, an editor,
`python3`, `pip` for pure-Python wheels via micropip) and a virtual file system saved in the project make
it feel like a Pi. Networking libraries (paho-mqtt, requests, sockets) go through the Cirku network model,
so a Pi gateway joins MQTT scenes. Light, instant start, deterministic; labelled `behavioural`.

**Level 2, full Linux (post-MVP, Phase 8).** The Tauri app runs `qemu-system-aarch64` as a sidecar on the
generic `virt` machine (faster and better supported than QEMU's partial `raspi4b`; QEMU has no Pi 5 model).
"Pi 4" and "Pi 5" are profiles over the same VM. The guest is a Cirku Debian arm64 image (or the user's own)
with a `cirku-bridge` service: the kernel's `gpio-sim` gives a real `/dev/gpiochip`, and GPIO/I2C/SPI/UART
travel over virtio-serial to sim-core; virtio-net joins the Cirku network. Serial console in the terminal
panel; snapshots for fast start. Heavy and non-deterministic, so it is an opt-in advanced mode.

## Project file (`project-format`)
Versioned JSON (`schemaVersion`), validated with zod: `devices[]`, `parts[]`, `wires[]` (pin↔pin),
`scene` (transforms, imported model refs), `environment` (zones, fields, agents), `network`,
`dashboards[]`, `firmware` (source refs per device), `files` (Pi virtual file system), `tests[]`.
Saved as a `.cirku` file on disk. Large binaries (GLB) are file or Storage references, never inline.
Migrations between schema versions live in the package.

## Supabase data model (as built, Phase 4)
Full schema: [[ERD]] / `cirku.dbml` (ADR-033). Summary:

| Table | Key columns | RLS |
|---|---|---|
| `profiles` | id (= auth.uid), display_name, avatar_url, plan | owner read; owner updates name/avatar only |
| `projects` | id, owner_id, local_id, title, current_version_id, visibility, thumbnail_path, remixed_from_id, size_bytes | owner all; public read |
| `project_versions` | id, project_id, document jsonb, created_by, device_name, size_bytes | read via project; written by `save_project_version()` |
| `assets` | id, owner_id, project_id, kind (model/thumbnail/part), storage_path, meta, size_bytes | owner, own folder only |
| `project_firmware` | project_id, part_instance_id, source_hash, data (gzip, base64), size_bytes | no direct access; written by the owner through `save_project_firmware`, read through `get_share_document` (ADR-114) |
| `share_links` | slug, project_id, version_id, expires_at, created_by, created_at, revoked_at | owner read / revoke; created and read through definer functions |
| `custom_parts` | id, owner_id, part_id, name, visibility, verified, storage_path, size_bytes | owner all; public listed; unlisted by id |
| `part_upload_events` | owner_id, created_at | no client access (daily upload count) |
| `ai_usage` | user_id, tokens, cost, created_at | owner read; no client writes |

Buckets (path `{uid}/...` inside each): `models` (private, 50 MB), `thumbnails` (public read, 1 MB), `parts` (owner + shared read, 20 MB).
Edge Functions: `share` (create link as the user; public read of a shared project, ADR-037), `delete-account`, and `storage-cleanup` (removes the files of deleted projects, versions, models and parts, ADR-039).
Limits: `cirku_limits()` (ADR-038). Sync model: ADR-034; cloud documents and asset refs: ADR-035; session and deep links: ADR-036.
`compile_jobs`, `compile_artifacts` and the `builds` bucket were removed from [[ERD]] by ADR-008.

## 3D model import
Open GLB/glTF, OBJ, FBX, STL from disk (3MF later, STEP later) → convert to GLB in a worker → fix units
(ask mm/m for STL), center origin, merge vertices → optimise (meshopt/Draco, KTX2 textures, LODs, warn
over ~500k tris) → annotate (mount points, materials, zones, moving parts) → save GLB next to the project
(and to Storage when cloud-saved) + sidecar JSON.

## AI integration
One **Project API** (`packages/project-api`) of typed commands; built-in assistant calls it directly,
the MCP server exposes the same commands.

| Group | Commands |
|---|---|
| Inspect | get_project, list_parts, get_part_datasheet, get_scene_graph, get_wiring |
| Build | add_device, add_part, connect_pins, place_in_scene, set_property, remove |
| Code | write_firmware, compile, get_compile_errors, write_file (Pi) |
| Run | start, pause, step, set_speed, run_scenario |
| Observe | read_serial, read_terminal, read_pins, get_mqtt_messages, get_sensor_values, screenshot_view |
| World | set_environment, add_agent, trigger_event |
| Test | assert, run_test_suite, get_test_report |

- Assistant modes: Explain (no edits), Suggest (diff to accept), Build (direct, undoable).
- Electrical rule checks run on every AI change (5 V into 3.3 V, missing pull-up, LED without resistor, pin over-current).
- Every AI action is a project version entry with author `ai`; all undoable.
- **MCP is local:** `cirku-mcp` (stdio) for Claude Desktop, Claude Code and other MCP clients; the app shows a copy-paste config. Scoped to the open project, read-only vs read-write, rate limits on compile/run. A remote MCP for cloud projects is a possible later add-on.
- The built-in assistant calls the provider straight from the app with the user's own key (Claude by default); there is no `ai-proxy` (ADR-055).
