---
name: end-session-handoff
description: Use before stopping work on Cirku (done, blocked, or near a usage limit) so another agent can continue.
---
# end-session-handoff

Do this even if the step is unfinished. Budget ~5% of your remaining capacity for it.

1. **Code:** commit work in progress on its branch (`wip:` prefix if broken). Never leave the only copy uncommitted. Push if a remote exists.
2. **Plan:** tick finished steps in `vault/01 Plan/Implementation Phases.md`. If a step is half done, leave it unchecked and add an indented note: `  - partial: <what's left>`.
3. **Project State:** rewrite `vault/04 Memory/Project State.md` sections: Current phase, Last session, Next step (one concrete action), Blockers, Branches.
4. **Handoff Log:** add a new entry at the **top** of `vault/04 Memory/Handoff Log.md` using `vault/Templates/Handoff Template.md`: date, agent, step ids, what changed (files/PRs), what's left, gotchas, how to verify.
5. **Decisions:** if you decided anything non-obvious, add an ADR with [[record-decision]].
6. **Outputs:** every file you produced is in the vault and linked, per [[save-output-to-vault]].
7. **Skills:** if you repeated a procedure, write it as a skill and index it.
8. Tell the user in one or two lines what you finished and what the next agent should do.
