---
tags: [plan, questions]
updated: 2026-12-15
---
# Open Questions

Decisions waiting on Mico. Agents: do not decide these yourselves; use the default noted and flag it.
When one is answered, move it to [[Decisions]] and update affected plan pages.

1. **First audience** — students and teachers (favour lessons, templates, auto-graded tests) or hobbyists and makers (favour part variety, real-device bridges)?
   *Working default:* both, with templates first. Note: desktop-only (ADR-008) leaves out Chromebook and locked-down school PCs, which matters most for classrooms.
2. **Licence** — business model answered by ADR-010 (open source, public GitHub repo). Still open: which OSI licence for the code (permissive MIT / Apache-2.0, or copyleft GPL-3.0 / AGPL-3.0) and for our 3D models (ADR-006). SignPath Foundation signing needs an OSI licence with no commercial dual-licensing. Pricing of the hosted AI assistant and cloud storage is still open too.
   *Answered 2026-12-15:* code is **GPL-3.0-only** (ADR-014). Still open: the licence of our own 3D models (ADR-006) and pricing of hosted AI and storage.
   *Working default:* keep code licence-clean (no GPL linked into the app; GPL tools as sidecars) so any licence stays possible.
3. **First board** — ESP32 or Arduino Uno on day one?
   *Working default:* Uno first (Phase 2, easiest real emulation), ESP32 HAL in Phase 5.
4. **Team size** — solo or a few people? Changes timings in [[Implementation Phases]].
   *Working default:* timings assume one developer plus AI agents.

## Smaller open items
- ~~UI kit~~ — default shadcn-vue (ADR-012)
- ~~2D wiring~~ — default custom SVG (ADR-013)
- ~~Compile worker host~~ — answered by ADR-008: compile is local, no worker.
- ~~Remote MCP host~~ — answered by ADR-008: MCP is a local stdio sidecar; remote MCP is a Phase 8 idea.
- Code signing (needed before 7.6): Windows can use **SignPath Foundation**, free for open source (OSI licence, signed builds from CI, a "Code signing policy" page, MFA, a first public release before applying; https://signpath.org/terms, checked 2026-12-15). macOS needs the paid Apple Developer account at launch. Not decided yet.
- ~~Ship the AVR core inside the installer or download it~~ — answered by ADR-009: bundled; ESP32/Pico download on first use.
- Pi Tier 2 guest image: Cirku Debian image + bring-your-own (recommended) or ship Raspberry Pi OS (licence check needed). See [[Linux Board Simulation]].

## Cloud until the marketplace earns money (2026-12-22, ADR-101)
Phase 10 no longer adds "Use my own Supabase". Until Phase 11 brings income, do cloud save, share links and part upload stay on the project's own Supabase, or are they switched off? They stay on for now; revisit if Supabase costs grow.
