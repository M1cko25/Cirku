---
tags: [agents, rules]
updated: 2026-12-14
---
# Agent Guide

For any AI agent (Claude Code, Codex, Cursor, Gemini CLI, ...) or human picking up Cirku.
The goal: **any agent can stop at any time and another can continue from this vault alone.**

## Read order at the start of a session
Run the [[start-session]] skill. In short:
1. [[Project State]] — current phase, last session, next step, blockers
2. last 3 entries of [[Handoff Log]]
3. the current phase in [[Implementation Phases]]
4. [[Decisions]] for anything touching your step
5. [[Skills Index]] — use a skill if one fits

## Working rules
- **Folder structure:** components, types and services live in separate folders (`components/`, `types/`, `services/`); see [[Decisions]] ADR-017. Component library: shadcn-vue; ReUI (React) only as a visual reference (ADR-016).
- **UI needs approval first:** describe any new or changed UI in text (layout, controls, states) and get Mico's approval before writing UI code. Don't use Figma MCP calls unless Mico asks ([[Decisions]] ADR-015).
- One step from [[Implementation Phases]] at a time. Small, reviewable commits; branch per step (`phase1/1.3-tres-canvas`).
- Commit messages: `type(scope): summary` (feat, fix, chore, docs, test, refactor). Mention the step id, e.g. `feat(scene): orbit camera presets [1.3]`.
- If the plan is wrong, don't silently diverge: change the plan page, and log why in [[Decisions]].
- Product questions in [[Open Questions]] are for Mico. Use the working default and flag it.
- Never commit secrets or `.env.local`. Service-role key never reaches the client.
- Don't add a dependency without a one-line reason in the PR/commit body; prefer MIT/Apache/BSD. **No GPL code linked into the app** (see Open Questions 2).

## Code conventions
- TypeScript strict; no `any` without a comment. Vue 3 `<script setup lang="ts">`, Composition API, Pinia stores in `stores/`.
- `packages/sim-core` and `packages/emulators`: **no Vue, no DOM**, deterministic (seeded RNG, sim clock only — never `Date.now()`).
- All editor mutations go through `project-api` commands (undoable, AI-callable).
- 3D: TresJS components for scene structure; raw Three.js in composables for hot loops; dispose geometries/materials on unmount.
- Supabase: schema changes only through migrations in `supabase/migrations`; every table has RLS; regenerate types after a migration.
- Tests: Vitest next to code (`*.test.ts`); sim features need a headless test; UI flows get Playwright later.
- Rust (Tauri): commands in `src-tauri/src/commands/`, return `Result<T, String>`, permissions in `capabilities/`.

## Before you stop
Always run [[end-session-handoff]] — even if you're cut off mid-step, leave the state written down.
If you are about to hit a usage limit, stop coding and do the handoff first.

## Where things go in the vault
| What | Where |
|---|---|
| Status, next step | `04 Memory/Project State.md` (overwrite) |
| What a session did | `04 Memory/Handoff Log.md` (append, newest on top) |
| A decision and its reason | `04 Memory/Decisions.md` (append ADR) |
| A repeatable procedure | new file in `03 Skills/` + line in [[Skills Index]] |
| A new term | `04 Memory/Glossary.md` |
| Research notes | `05 Research/` |
| Plans, specs, ERDs | `01 Plan/` |
| Designs and diagrams | `06 Design/` |
| Reports and reviews | `07 Reports/` |

Full rules for any output (naming, frontmatter, linking, logging): [[save-output-to-vault]].
