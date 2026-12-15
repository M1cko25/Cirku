---
name: record-decision
description: Use when making or changing an architecture, stack, or product decision for Cirku.
---
# record-decision

1. Open `vault/04 Memory/Decisions.md`; take the next ADR number.
2. Append using `vault/Templates/Decision Template.md`: title, date, status (proposed | accepted | superseded by ADR-x), context, decision, consequences, who decided (Mico or agent name).
3. Product decisions need Mico: record them as `proposed` until Mico confirms. Technical choices inside the plan an agent may mark `accepted`.
4. Update every plan page the decision affects, and remove the item from `Open Questions.md` if it answers one.
