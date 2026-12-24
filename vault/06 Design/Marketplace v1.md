---
tags: [design, ui, phase-11]
status: waiting for Mico's approval
updated: 2026-12-24
author: Claude
---
# Marketplace v1 (Phase 11, stage 1)

UI description per [[Decisions]] ADR-015 for free sharing ([[Implementation Phases]] Phase 11, ADR-109). No code before Mico approves. Everything is free in stage 1; prices and **Buy** come in stage 2.

## A. Website
- **Top bar:** Marketplace next to Tutorials, and the account button when signed in.
- **Marketplace home:** search, filters by kind (whole setups, circuits, code, worlds, parts) and by board, cards with picture, kind, price, title, maker and boards.
- **Listing page:** pictures, "Look around in 3D" (free items only), what you get, parts inside, reviews. Beside it: **Get and open in Cirku**, **Download the file**, boards, needed Cirku version, size, licence, **Report this item**.
- **Finish your listing:** opened from the app. Title, description, pictures, licence in plain words, a preview of the card, **Send for review**.
- **Your listings:** live, in review, needs changes (with the reviewer's message) and drafts. Visitors see only the live ones.
- **Review queue:** reviewers only. Automatic checks, **Open in Cirku to test**, then Approve, Ask for changes or Reject.

## B. App
- **Publish to marketplace** window, from the Cirku menu and the Share window. Tick circuit, code, world, custom parts and dashboard; all together is a whole setup. A password in the code blocks **Continue on the website** until it is blanked out. Each custom part asks who made it.
- **Market** button in the left bar, with **Browse** and **My library**.
- **Add** on a circuit, world or code asks: add to the open project, or open as a new project. A whole setup always opens as a new project.
