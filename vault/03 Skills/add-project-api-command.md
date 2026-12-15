---
name: add-project-api-command
description: Use when adding any editor action so the UI, built-in assistant and MCP server can all call it.
---
# add-project-api-command

1. In `packages/project-api/src/commands/<group>/<name>.ts` define: `name` (snake_case), `description` (written for an AI reader), `input` and `output` zod schemas, `group` (inspect|build|code|run|observe|world|test), `mutates: boolean`, `costly: boolean`.
2. Implement `execute(ctx, input)`. Mutating commands must return an inverse for undo and must not touch Vue/Pinia directly — they operate on the project document and sim handles in `ctx`.
3. Register in `packages/project-api/src/registry.ts`.
4. If `mutates`, run electrical rule checks after execute and include warnings in the output.
5. UI: call it via `useProjectApi().run('<name>', input)`, never by editing the store directly.
6. MCP: the server auto-exposes registry commands; confirm scope (read-only commands for read scope only) and rate limits if `costly`.
7. Tests: unit test execute + undo round-trip; an MCP schema snapshot test.
