---
tags: [skills, index]
updated: 2026-12-15
---
# Skills Index

Reusable procedures for any agent. Each skill file has YAML frontmatter (`name`, `description`)
compatible with Claude Code skills; other agents just read them as Markdown.

| Skill | Use when |
|---|---|
| [[start-session]] | Starting any work session on Cirku |
| [[end-session-handoff]] | Finishing, blocked, or near a usage limit |
| [[add-a-part]] | Authoring, validating, testing, and registering a new part with Part SDK v1 |
| [[add-part]] | Legacy quick checklist for adding a part (superseded by [[add-a-part]]) |
| [[add-project-api-command]] | Adding an editor action that the UI, assistant and MCP can call |
| [[connect-supabase]] | Connecting the app and CLI to the Supabase project, keys and env files |
| [[supabase-migration]] | Changing the database, RLS, or storage buckets |
| [[erd-dbml]] | Making or updating an ERD (dbdiagram.io DBML) |
| [[tauri-command]] | Adding a desktop-only capability in Rust |
| [[record-decision]] | Making an architecture or product decision |
| [[blender-part-asset]] | Making or changing a part/board 3D model (GLB) in Blender |
| [[bundle-arduino-toolchain]] | Shipping arduino-cli + the AVR core in the installer, first-use downloads for ESP32/Pico, CI prefetch |
| `skills/cirku-circuit-builder/SKILL.md` (repo root) | An AI app *using* Cirku over MCP builds or fixes a circuit: breadboard coordinates, rail numbering, wire ends, checks, and (from Phase 9) shields, base boards, HATs, cameras and logic ICs (mount do not wire, pin conflicts, VCC/GND, ESP32-CAM base, Pi camera ribbon). Served as the `get_building_guide` MCP tool; edit the file, not a copy |
| [[save-output-to-vault]] | Producing any output (research, plan, ERD, design, report) that must be saved in the vault |

**Adding a skill:** copy an existing one, keep it under ~60 lines, add a row here. Make a skill when
you've done the same multi-step procedure twice.
