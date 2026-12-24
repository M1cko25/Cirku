---
tags: [design, ui, phase-11]
status: approved by Mico 2026-12-24
updated: 2026-12-24
author: Claude
---
# Marketplace v1 (Phase 11, stage 1)

UI description per [[Decisions]] ADR-015 for free sharing ([[Implementation Phases]] Phase 11, ADR-109). Everything is free in stage 1; the Cirku Plus page comes in stage 2, prices and **Buy** in stage 3.

## A. Website
- **Top bar:** Marketplace next to Tutorials, and the account button when signed in.
- **Marketplace home:** search, filters by kind (whole setups, circuits, code, worlds, parts) and by board, cards with picture, kind, price, title, maker and boards.
- **Listing page:** pictures, "Look around in 3D" (free items only), what you get, parts inside, reviews. Beside it: **Get and open in Cirku**, **Download the file**, boards, needed Cirku version, size, licence, **Report this item**.
- **Finish your listing:** opened from the app. Title, description, pictures, licence in plain words, a preview of the card, **Send for review**.
- **Your listings:** live, in review, needs changes (with the reviewer's message) and drafts. Visitors see only the live ones. A bar shows how many of the 5 free listings are used.
- **Cirku Plus (stage 2 only):** free and paid plan side by side, and what happens when you stop paying.
- **Review queue:** reviewers only. Automatic checks, **Open in Cirku to test**, then Approve, Ask for changes or Reject.

## B. App
- **Publish to marketplace** window, from the Cirku menu and the Share window. Tick circuit, code, world, custom parts and dashboard; all together is a whole setup. A password in the code blocks **Continue on the website** until it is blanked out. Each custom part asks who made it.
- **Limit reached:** at 5 of 5 the window lists your live listings and offers **Take down and continue**.
- **Market** button in the left bar, with **Browse** and **My library**.
- **Add** on a circuit, world or code asks: add to the open project, or open as a new project. A whole setup always opens as a new project.

## C. As built, and how to switch it on
Differences from the description above:
- "Look around in 3D" needs an account, like Get, and shows the project without Run. It is on whole setups, circuits and worlds. Code alone and parts have no scene. The website shows the web viewer (`/p/?embed=market`) in a frame and hands it the file (ADR-116).
- The review queue has **Download to test in Cirku** instead of **Open in Cirku to test**.
- Blanking a password changes the uploaded copy only. The project that is open keeps it. The same value in a simulated Wi-Fi router is changed too, so both still match.
- Code on its own brings its boards. When it is added to a project it comes with a new board, joins the Python files of a Pi, or replaces the sketch of an Arduino board (undo brings it back).
- An unchanged starter template cannot be published.
- **Publish as** can update one of your listings. An update of a live listing needs no free place.

Launch order (each step changes something live and needs Mico's OK):
1. Merge the database, apply the migration and redeploy `delete-account`. **Done 2026-12-24.** Before the marketplace opens, also apply `20261224140000_market_look.sql` and publish the web viewer (merging to main does that).
2. Add a reviewer: `insert into public.market_reviewers values ('<user id>')`.
3. In Supabase, allow the redirect address `https://cirku-web.vercel.app/marketplace/**`. Check that its email sender is enough for public sign-ins.
4. Set the repository variable `MARKETPLACE` to 1 and release a new app version.
5. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` on Vercel and redeploy.
6. Publish Cirku's own listings (11.8).
