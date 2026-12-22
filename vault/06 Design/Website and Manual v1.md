---
tags: [design, ui, phase-10]
status: waiting for Mico
updated: 2026-12-22
author: Claude
---
# Website and Manual v1 (Phase 10)

Written UI description per [[Decisions]] ADR-015 for the Cirku website with the whole manual on it ([[Implementation Phases]] Phase 10, ADR-101). No code before Mico approves. The marketplace joins this website in Phase 11 and gets its own description then.

**Goal:** a visitor understands what Cirku is in ten seconds, downloads it, and finds the answer to any "how do I…" question without asking anyone.

## A. Look
- Same style as the app: white panels on light grey, dark text, Cirku orange (`#e0501f`) for main buttons and the current page, Inter for text, JetBrains Mono for code, rounded corners. A dark version, picked from the visitor's system with a switch in the top bar.
- Pictures are real screenshots of the released app. No stock photos, no brand logos of board makers (ADR-004).

## B. Top bar (every page)
- Left: Cirku logo and name (goes home). Middle: **Manual**, **Parts**, **Tutorials**. Right: search box ("Search the manual", Ctrl+K), light/dark switch, GitHub icon, orange **Download** button.
- Phase 11 adds **Marketplace** next to Tutorials. It is not shown before it works.
- Phone: logo, search icon and a menu button.

## C. Home page, top to bottom
1. **Headline** "Build your whole IoT system in 3D before you buy hardware", one line under it, a **Download for Windows** button (names the visitor's own system; on a phone it says "See the manual") and a second button **Read the manual**. A large app screenshot of a running project beside it (below it on phones).
2. **Why Cirku:** six short cards: real firmware runs, a 3D room your sensors react to, Wi-Fi and MQTT included, make your own parts, AI can build with you, free and works offline.
3. **See it work:** three template projects with a screenshot each, linking to their tutorials.
4. **What it runs:** Arduino, ESP32 / ESP8266, Pico, Raspberry Pi and the number of built-in parts (counted from the part files), linking to Parts.
5. **Good to know:** two lines on what Cirku can't do, linking to Limitations.
6. **Download:** three cards (Windows, macOS, Linux), the visitor's system first, with the current version.
7. **Footer:** Manual, Limitations, Privacy, Licence, GitHub, Report a problem.

## D. Manual pages
- **Left sidebar:** the sections below, folding, current page in orange. **Middle:** the page, text no wider than about 75 characters. **Right:** "On this page" links (hidden on small screens). **Bottom:** Previous / Next and "Something wrong on this page?" (opens a GitHub issue).
- Every guide has the same shape: what it is for (one or two sentences), numbered steps with screenshots, a **Limits** box when the feature has any, and related pages.
- Code blocks have a **Copy** button. Notes and warnings are coloured boxes.
- Phone: the sidebar opens from a "Menu" button at the top of the page.

| Section | Pages |
|---|---|
| Start here | Why Cirku (benefits), Install, Blink an LED, Tour of the screen |
| Build | Parts, wires, breadboard and 2D view, bench supply, room and people, 3D model import |
| Code and run | Editor, compile, Run / Stop and speed, Serial Monitor, plotter, Problems |
| Boards | Arduino, ESP32 / ESP8266, Pico, Raspberry Pi, shields / HATs / bases, cameras, upload to a real board |
| Network | Wi-Fi router, MQTT, dashboard, packet inspector, faults, Real network |
| Make your own part | Part Builder, controls, potentiometers, behaviour scripts, sharing a part |
| AI | Assistant, connect Claude or another AI, command list |
| Save and share | Files, account, cloud save, share links, web viewer |
| Help | Troubleshooting, Limitations, FAQ, shortcuts, settings, privacy |

## E. Parts and Tutorials
- **Parts:** a grid of picture cards with a filter by type and a name filter. A part page has its picture, pin table, properties, controls, which boards it works with, limits, and an example wiring where one exists. Made from the part files, so new parts appear by themselves.
- **Tutorials:** one card per template with a screenshot and a level (Beginner, Intermediate, Advanced). Each tutorial: what you build, parts used, wiring, the code explained, "Try changing this".

## F. Loading, empty and error states
- Search with no result: "Nothing found for '…'" with links to Troubleshooting and Report a problem.
- Unknown address: "This page doesn't exist" with search and a link to the manual.
- Pages are readable without JavaScript; search and the theme switch need it.

## G. Where it lives
- `apps/site`, rebuilt with VitePress (Vue and Markdown, built-in search and dark mode; stable 1.x), home page included. Still published by `pages.yml` at https://m1cko25.github.io/Cirku/, no new cost. Old addresses and the web viewer (`/p/`) keep working.
- GitHub does not allow Pages to host an e-commerce site ([GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), read 2026-12-22), so the marketplace needs other hosting in Phase 11. An own domain bought before then would keep links from changing; optional, Mico decides.
- No accounts, cookies or trackers on the website in Phase 10.
