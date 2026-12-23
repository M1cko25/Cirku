# Cirku

Cirku is a 3D IoT simulator for computer engineers and IoT enthusiasts. Build a whole IoT system
(boards running real firmware, sensors in a simulated room, a network, an MQTT broker and a
dashboard) in a 3D scene before you buy any hardware.

**Website and manual:** <https://cirku-web.vercel.app>

It is a desktop app for Windows, macOS and Linux, built with Tauri 2, Vue 3, TresJS (Three.js) and
Supabase. Status: early development (Phase 0, groundwork).

## Develop

You need Node 22 or newer, Rust (via [rustup](https://rustup.rs)), Git LFS, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
git lfs install
npm install
npm run dev        # opens the desktop app (tauri dev)
npm run dev:web    # the UI alone in a browser, with a mock platform
npm test           # Vitest across all packages
npm run lint
npm run typecheck
npm run build      # unsigned installers in apps/desktop/src-tauri/target/release/bundle
```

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

Contributors and AI agents: start with [AGENTS.md](AGENTS.md) and [vault/00 Home.md](vault/00%20Home.md).

AI apps connected to Cirku (Claude, Codex, Cursor, ...): read
[skills/cirku-circuit-builder/SKILL.md](skills/cirku-circuit-builder/SKILL.md) before building a
circuit. The MCP server serves the same text as the `get_building_guide` tool.

## License

Cirku is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License, version 3 only](LICENSE) (SPDX: GPL-3.0-only).

Some 3D models are derived from KiCad libraries and stay CC-BY-SA 4.0; see the vault's 3D Asset Plan.
