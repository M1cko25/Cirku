---
tags: [design, ui, phase-10]
status: approved by Mico 2026-12-24
author: Claude (Opus 5.6)
updated: 2026-12-24
---
# Links to the Manual v1 (step 10.11)

Written UI description per [[Decisions]] ADR-015. **Approved by Mico on 2026-12-24 and built** (`services/manual.ts`, `components/common/ManualLink.vue`). It adds links from the app to the manual at https://cirku-web.vercel.app. No new windows and no new screens.

Every link opens the user's own browser. Cirku itself loads nothing from the website, so the app still works offline. The links send no information about the user or the project.

## A. Help menu
A new first item, **Documentation**, with a small "opens in browser" arrow on the right. It opens the manual's start page. A thin line separates it from the three items that are there now:

1. **Documentation** ↗
2. (line)
3. Build a smart room in 15 minutes
4. Restart the tour
5. Send feedback…

The lesson has an open book icon today. Documentation takes the open book, and the lesson gets a graduation cap.

## B. Parts
A small text link, **Learn more** ↗, in the grey text colour, orange when the mouse is on it. It opens the page of that part (pins, properties, controls, limits).

- **Inspector, one part selected:** at the right end of the line with the part type ("LED 5 mm").
- **Inspector, while placing a part:** in the same place, next to the category.

Parts people made themselves have no page, so they have no link.

## C. Problems list
Each row whose problem is explained in the manual gets **Learn more** ↗ before the **Show** button. It appears when the mouse or the keyboard focus is on the row, so the list stays calm.

| Problem | Opens |
| --- | --- |
| LED without a resistor, too much current, too much voltage, short circuit, two outputs against each other, unpowered or floating logic chip | The Problems page, at "Errors that block Run" or "Warnings that do not block Run" |
| Compiler errors | The Problems page, at "Compiler errors" |

Any other problem has no link, so a link never leads to a page that does not explain it.

## D. When something fails
The same **Learn more** ↗, at the end of the message, in three places where people get stuck:

| Where | Opens |
| --- | --- |
| A compiler download fails | Troubleshooting, "Compiler download fails" |
| Upload to board says "No ports found. Plug in a board with a USB cable." | Uploading to a real board, "My board isn't listed" |
| The Network panel says "No router found" for a board | Troubleshooting, "No Wi-Fi connection" |

## E. Safety net
The app lists every manual page and heading it links to (`MANUAL_PAGES`). Cirku-web copies that list with `scripts/sync-from-app.mjs`. The website's checks fail if one of them is renamed or removed, so an installed app never has a dead link.

## Not included
Links in Settings, in the AI chat and in the tour. They can follow later if people miss them.
