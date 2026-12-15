@AGENTS.md

# Claude Code notes

- The shared instructions for every agent are in `AGENTS.md` (imported above). Follow them.
- Skills live in `vault/03 Skills/` as plain Markdown so every agent can use them. To make one a native
  Claude Code skill, copy it to `.claude/skills/<name>/SKILL.md` (the frontmatter is already compatible).
- When you approach your usage limit, stop starting new work and run the handoff in
  `vault/03 Skills/end-session-handoff.md` first.
