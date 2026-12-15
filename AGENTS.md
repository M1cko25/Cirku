# AGENTS.md — start here

This file is for any AI coding agent (Claude Code, Codex, Cursor, Gemini CLI, Aider, ...) working on **Cirku**.

Cirku is a 3D IoT simulator for computer engineers and IoT enthusiasts: build a whole IoT system
(many boards running real firmware, sensors in a simulated room, a network, an MQTT broker and a
dashboard) in a 3D scene before buying hardware. It ships as a **desktop app only** (Windows, macOS,
Linux); there is no web version (ADR-008).

## The knowledge base is the Obsidian vault in `vault/`

Everything an agent needs — plan, architecture, phase plan, skills, decisions and the current state
of work — lives in `vault/`. Read in this order before doing anything:

1. `vault/00 Home.md` — map of the vault
2. `vault/04 Memory/Project State.md` — **what phase we are in, what is done, what is next**
3. `vault/02 Agents/Agent Guide.md` — working rules and the handoff protocol
4. `vault/01 Plan/Implementation Phases.md` — the step list; pick the next unchecked step
5. `vault/03 Skills/Skills Index.md` — reusable procedures; use a skill when one fits

## Stack (decided 2026-12-14, desktop-only since 2026-12-15)

- Tauri 2 (desktop shell, Rust) + Vue 3 + Vite + TypeScript (UI runs in the Tauri webview)
- Three.js through TresJS for the 3D scene
- Supabase for backend: Auth, Postgres (with RLS), Storage, Edge Functions, Realtime
- Local compile: arduino-cli as a Tauri sidecar (no cloud compile); Raspberry Pi via Pyodide, later QEMU
- npm workspaces monorepo (ADR-011); simulation core in Web Workers / WebAssembly

Details and reasons: `vault/01 Plan/Tech Stack.md`.

## Non-negotiable rules

- **Before you stop** (finished, blocked, or near your usage limit), follow the end-of-session skill:
  `vault/03 Skills/end-session-handoff.md`. Update `Project State.md` and append to `Handoff Log.md`.
  Another agent must be able to continue from the vault alone.
- **Every output goes in the vault** (research, plans, ERDs, designs, reports): follow
  `vault/03 Skills/save-output-to-vault.md` for where it goes, naming, frontmatter, and linking it
  from `vault/00 Home.md` and the Handoff Log. This applies to Orca bots and any other AI too.
- Record any architecture or product decision in `vault/04 Memory/Decisions.md` (ADR style).
- Never commit secrets. Supabase keys go in `.env.local` (git-ignored); only the publishable (anon) key may reach the client.
- `packages/sim-core` must stay UI-free and deterministic (seeded). No Vue or DOM imports there.
- Keep the vault in plain Markdown with `[[wikilinks]]`; do not require Obsidian plugins to read it.
