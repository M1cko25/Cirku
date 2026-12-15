---
name: start-session
description: Use at the start of any work session on Cirku to load project state and pick the next step.
---
# start-session

1. Read `vault/04 Memory/Project State.md`. Note current phase, next step, blockers.
2. Read the newest 3 entries in `vault/04 Memory/Handoff Log.md`.
3. Open `vault/01 Plan/Implementation Phases.md`, find the current phase, pick the **first unchecked step** (unless Project State names a different one or the user asked for something specific).
4. Skim `vault/04 Memory/Decisions.md` for decisions touching that step.
5. Check the repo: `git status`, `git log --oneline -10`, current branch. If there is uncommitted work from a previous agent, read the last handoff before touching it.
6. Check `vault/03 Skills/Skills Index.md` for a skill that fits the step.
7. Update `Project State.md` → "In progress" with the step id, your agent name, and the date. Then start.
