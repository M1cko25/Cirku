# Cirku

Cirku is a 3D IoT simulator for computer engineers and IoT enthusiasts. Build a whole IoT system
(boards running real firmware, sensors in a simulated room, a network, an MQTT broker and a
dashboard) in a 3D scene before you buy any hardware.

**Website and manual:** <https://cirku-web.vercel.app>

It is a desktop app for Windows, macOS and Linux, built with Tauri 2, Vue 3, TresJS (Three.js) and
Supabase. It is free and open source. Get it from the
[latest release](https://github.com/M1cko25/Cirku/releases/latest).

## Develop

New here? [CONTRIBUTING.md](CONTRIBUTING.md) explains the whole way from cloning to a pull request.

You need Node 22 or newer, Rust (via [rustup](https://rustup.rs)), Git LFS, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
git lfs install
npm install
node apps/desktop/scripts/prefetch-toolchains.mjs   # once: arduino-cli and the AVR compiler
npm run dev        # opens the desktop app (tauri dev)
npm run dev:web    # the UI alone in a browser, with a mock platform
npm test           # Vitest across all packages
npm run lint
npm run typecheck
npm run build      # unsigned installers in apps/desktop/src-tauri/target/release/bundle
```

### Run it with Docker

You only need [Docker](https://docs.docker.com/get-started/get-docker/) (Compose 2.22 or newer) and Git LFS:
no Node, Rust or system libraries. After cloning, run `git lfs install` and `git lfs pull` once, or the 3D models are
missing.

| What | Command | Open |
| --- | --- | --- |
| The UI alone, with a mock platform | `docker compose up --build --watch` | <http://localhost:1420> |
| The whole desktop app | `docker compose up --build --watch desktop` | <http://localhost:6080/vnc.html?autoconnect=1&resize=scale> |

- With `--watch`, files you save are copied into the container and the app reloads.
- Use the UI alone for most work: it is fast and uses your graphics card. It does not compile sketches; `npm run dev:web`
  behaves the same way.
- The desktop app runs on a virtual screen that you see in the browser. It compiles Arduino sketches. The first start
  builds the Rust side and takes several minutes. The 3D view is slow because it has no graphics card, there is no sound,
  and USB boards and browser sign-in do not work. For those, install the tools above.
- Tests: `docker compose run --rm --build ui npm test` (also `npm run lint` and `npm run typecheck`).
- Supabase keys are optional: put them in `.env` (see [.env.example](.env.example)).
- `docker compose --profile desktop down` stops everything. Add `--volumes` to also delete the Rust build and the projects saved in the
  container.

Installers are not built with Docker; GitHub Actions does that.

## Layout

```
apps/desktop/          Vue 3 + Vite app; src-tauri/ is the Tauri (Rust) shell
packages/              ui, scene, sim-core, emulators, parts, project-format, project-api, supabase-client
supabase/              local Supabase config, migrations and Edge Functions
assets-src/            Blender sources of the 3D parts (Git LFS)
tools/blender/         the pipeline that builds parts into packages/parts
vault/                 plan, architecture, decisions and agent skills (an Obsidian vault in plain Markdown)
skills/                skills for AI apps that build circuits in Cirku over MCP
```

How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). AI agents: start with [AGENTS.md](AGENTS.md) and [vault/00 Home.md](vault/00%20Home.md).

AI apps connected to Cirku (Claude, Codex, Cursor, ...): read
[skills/cirku-circuit-builder/SKILL.md](skills/cirku-circuit-builder/SKILL.md) before building a
circuit. The MCP server serves the same text as the `get_building_guide` tool.

## License

Cirku is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License, version 3 only](LICENSE) (SPDX: GPL-3.0-only).

Some 3D models are derived from KiCad libraries and stay CC-BY-SA 4.0; see the vault's 3D Asset Plan.
