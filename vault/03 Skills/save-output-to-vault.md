---
name: save-output-to-vault
description: Use whenever you (any AI agent or Orca bot) produce an output for Cirku — research, plan, ERD, diagram, design, decision, report, spec — so it is saved in the vault where the next agent will find it.
---
# save-output-to-vault

An output that is not in the vault does not exist for the next agent. Chat replies, bot home folders,
scratch folders and artifacts links are not enough: put the file (or a note with the link) in `vault/`.

1. **Pick the place** (create the folder if it doesn't exist yet, and add it to [[00 Home]]):

   | Output | Folder | Example |
   |---|---|---|
   | Market, competitor, tech or user research | `05 Research/` | `Market Analysis.md` |
   | Plan, spec, architecture, schema, ERD | `01 Plan/` | `ERD.md` + `cirku.dbml` |
   | UI/UX design, mockup, 3D/scene design, diagram not tied to one plan | `06 Design/` | `Editor Layout.md` + images in `06 Design/assets/` |
   | Report or review (test run, audit, perf check, code review) | `07 Reports/` | `2026-12-14 Perf Check.md` |
   | Decision and its reason | append ADR to `04 Memory/Decisions.md` via [[record-decision]] | |
   | Repeatable procedure | `03 Skills/` + row in [[Skills Index]] | `erd-dbml.md` |
   | New term | `04 Memory/Glossary.md` | |
   | Agent rules / how-to-work notes | `02 Agents/` | |

   Code never goes in the vault; it goes in the repo. Link to it instead.
2. **Name it** in Title Case words, no ids or agent names: `Market Analysis.md`, `ERD.md`. Dated
   reports start with the date: `2026-12-14 Perf Check.md`. Source files that tools read keep their
   own extension and lower-case name next to the note (`cirku.dbml`, `scene.svg`).
3. **One topic, one file.** If a note on the topic exists, update it (bump `updated:`) instead of
   making `... v2.md`. Old content worth keeping goes under a `## History` heading at the bottom.
4. **Frontmatter** on every `.md`:
   ```yaml
   ---
   tags: [research]        # area: research, plan, database, design, report, ...
   updated: 2026-12-14
   author: Ethan (Orca bot) # who made it; "Claude", "Ken (Orca bot)", "Codex", ...
   status: draft            # draft | reviewed (Mico approved) | superseded
   ---
   ```
5. **Body:** first line says what it is and what it's for. Then the content. Cite sources as full
   links with the date seen; say which numbers are estimates. Formats: diagrams in a code block of
   their tool's syntax (ERDs in DBML, see [[erd-dbml]]); images in an `assets/` folder next to the
   note, linked with `![](assets/name.png)`. Plain Markdown and `[[wikilinks]]`, no Obsidian plugins.
6. **Link it in** so it can be found:
   - add a line under the right heading in [[00 Home]] (`- [[Market Analysis]] — one-line summary`);
   - wikilink it from the notes it relates to (e.g. [[Architecture]] → [[ERD]]);
   - if it answers something in [[Open Questions]], note that there.
7. **Log it:** add or extend your entry at the top of [[Handoff Log]] (what file, who asked, what's
   left, how to verify). If it changes the next step, update [[Project State]]. See [[end-session-handoff]].
8. **Touch only your files.** Don't edit other notes beyond the links in step 6 unless asked.
9. **Tell the person** the vault path(s) in your reply.

Orca bots: write straight to the `vault\...` folder inside the Cirku project folder;
your own home folder is for your memory, not for Cirku outputs.
