---
tags: [memory, log]
---
## 2026-12-24 — Claude (Opus 5.6): links from the app to the manual (10.11)
- **Changed:** branch `feat/manual-links` in both repos. Help > Documentation; "Learn more" on built-in parts, on problems the manual explains, on a failed compiler download, on "No ports found" and on "No router found". All pages are in `services/manual.ts`; `services/siteUrl.ts` holds the site address.
- **Adding a link:** name the page in `MANUAL_PAGES`, then run `scripts/sync-from-app.mjs` in Cirku-web; its test fails when the page or heading does not exist.
- **Verify:** `npx vitest run apps/desktop/src/services/manual.test.ts apps/desktop/src/components`. Checked in Chromium with a stand-in for the browser opener, not in the desktop app.
- **Also:** the "Example code compiles" job in Cirku-web used `actions/checkout@v4`, which cannot fetch this SHA-256 repository; it uses `git clone` now.

---
## 2026-12-25 — Claude (Opus 5.6): Cirku Plus started, then put on hold
- **Decided:** Mico keeps Cirku free with 5 live listings per person until there are many users (ADR-118).
- **Kept, not merged:** branch `feat/cirku-plus`: limits per person, what happens when a plan ends (tested on the local stack only) and a draft of the screens, which Mico did not approve.
- **Launch progress of stage 1 (told by Mico):** migrations, reviewer, redirect address and email sender are done, v1.1.1 already has Publish to marketplace, `/marketplace` is live, and publishing the starter listings has begun.
- **Left:** the rest of 11.8, and `feat/cloud-100-mb` after v1.1.2.

---
## 2026-12-24 — Claude (Opus 5.6): Phase 10 checked, starter listings, 100 MB cloud space
- **Steps:** 10.2-10.5 and 10.7-10.9 ticked, most of 10.12, 10.11 described, 11.6 (cloud space) and 11.8 prepared.
- **Branches:** `feat/phase-10-rest` (on top of `feat/market-look`) and `feat/cloud-100-mb` (also on top of it) here; `feat/manual-checks` (on top of `feat/marketplace-finish`) in Cirku-web. Merge the lower ones first.
- **Changed here:** `description` and `limits` in every `part.json`, with a test. `esp01` and `esp8266_nodemcu` now say behavioural (they run through the HAL, not cycle by cycle). `examples/marketplace/` with three setups, built by `services/exampleProjects.ts` and run in `sim/exampleProjects.test.ts`.
- **Cloud space:** migration `20261224150000_cloud_space_100_mb.sql` and `cloudLimits.ts`. Not applied live. Run the query at the top of the file first. After the release, change "500 MB" in Cirku-web `content/docs/account-and-cloud.mdx`.
- **Verify:** `npx vitest run packages/parts/src/partTexts.test.ts apps/desktop/src/sim/exampleProjects.test.ts`, `npm run test:rls`; in Cirku-web `node scripts/check-sketches.mjs <path to Cirku>`.
- **Not run here:** 8 Raspberry Pi camera tests and 12 database tests that need Edge Functions (their downloads were blocked).
- **Found, not fixed:** on an Uno, `digitalRead` right after `pinMode(pin, INPUT_PULLUP)` reads LOW for the first 1 to 5 ms in the simulator. A real board reads HIGH almost at once. A sketch that checks a button in `setup()` sees a false press.
- **Left:** Mico's approval of [[Links to the Manual v1]], then build it; publish the five listings once the marketplace is open; new screenshots for the manual.

---
## 2026-12-24 — Claude (Opus 5.6): marketplace on the website finished, Phase 10 gaps
- **Steps:** 11.2 ("Look around in 3D", the last missing piece of the website), 10.1 (old links), 10.6, 10.10. ADR-116.
- **Changed here:** migration `20261224140000_market_look.sql` with a test, `apps/share-page/src/embed.ts`, `apps/site` now only forwards to the website, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, README.
- **Branches:** `feat/market-look` here, `feat/marketplace-finish` in Cirku-web. Both need pushing and a pull request.
- **Changed in Cirku-web:** `components/market/look3d.tsx`, the account button in the top bar (`components/site/account-button.tsx`), the manual page `marketplace.mdx` (hidden while the marketplace is off), the code explanation and "Try changing this" for all 14 tutorials, readable wire colours.
- **Verify:** `npm run test:rls`, `npx vitest run --project share-page`. By hand: `npx supabase start`, `npm run dev -w @cirku/share-page`, and Cirku-web with `NEXT_PUBLIC_VIEWER_URL=http://127.0.0.1:4321/`.
- **Checked** in Chromium against a local Supabase: browse, search, 3D view (desktop and phone), download, review, report, finishing a draft, approving, taking down. Not checked: a sign-in link from a real email, GitHub and Google sign-in, Safari. `delete-account` could not run in that test (its download was blocked there), nor could the 8 Raspberry Pi camera tests of `npm test`, for the same reason.
- **Left:** the launch steps in [[Marketplace v1]] section C, 11.8, cloud saves 500 MB to 100 MB, 10.11 (needs an approved description), and the sketch check of 10.12.

## 2026-12-24 — Claude (Opus 5.6): the Assistant panel shows the connected AI app
- **Changed:** branch `claude/project-thread-kgduja`, ADR-115, [[AI Assistant and MCP v1]] section B.1. `AssistantPanel.vue`, new `ConnectedAppCard.vue` and `services/mcpActivity.ts`, `displayClientName` in `project-api`.
- **Verify:** `npx vitest run apps/desktop/src/components/assistant packages/project-api/src/mcp.test.ts`. Checked in Chromium with real MCP messages fed to the store, not yet in the desktop app with Claude Desktop.
- **Left:** merge before the `v1.1.1` tag (Mico wants it in that version). The website manual's page on connecting an AI app can mention the panel once it is out.

## 2026-12-24 — Claude (Opus 5.6): shared projects run in the browser
- **Changed:** branch `claude/project-thread-25rekg`, ADR-114 in [[Decisions]]. App: Share compiles and uploads compiled code (`stores/share.ts`, `services/cloud/shareFirmware.ts`), `services/simSession.ts` split out of the simulation store. Page: `run.ts`, `runPlan.ts`, `RunBar.vue`, `isolation.ts`, `public/sw.js`. Database: `20261224130000_share_firmware.sql`. Moving objects now also show on the page before Run.
- **Verify:** `npx vitest run --project share-page`, `npx vitest run apps/desktop/src/stores/share.test.ts`, `npm run test:rls` (local Supabase). To try the page without Supabase: build it with `--base /Cirku/p/` and dummy `VITE_SUPABASE_*` values, serve it without extra headers and mock the share function in Playwright.
- **Checked in Chromium only:** Uno, Nano, Mega, Pico, NodeMCU, ESP32, ESP32-CAM, Pi 4 and Pi 5, and the templates; mouse clicks on buttons; phone size; Python can't reach another site.
- **Left:** merge after the `v1.1.1` tag. Live migration before the next app release (Mico's typed OK). iPhone/Safari and slow phones. The website manual's page about sharing when the release is out.

## 2026-12-24 — Claude (Opus 5.6): rule for paid marketplace items
- **Changed:** ADR-113 and step 11.11, vault only. Paid pages hide the wiring, code and project file until they are paid. Decided by Mico; to be built with stage 3.

## 2026-12-24 — Claude (Opus 5.6): the version conflict question is reachable from Share
- **Bug:** "This project changed on ..." opened behind the Share window. A click closed it, and Share then said to choose a version without a way to do so.
- **Changed:** branch `claude/project-thread-isw0ah`, ADR-112. The question opens on top; Share has **Choose a version** if it was closed; false conflicts with this PC's own saves are gone; "Keep both" no longer overwrites an earlier "(copy)" file.
- **Verify:** `npx vitest run apps/desktop/src/stores/cloudSync.test.ts apps/desktop/src/stores/share.test.ts`. The dialogs were checked in Chromium with a stand-in for Supabase, not against the live project.
- **Left:** merge. Mico decides if it goes into v1.1.1 (then the tag goes on the new merge commit).

## 2026-12-24 — Claude (Opus 5.6): v1.1.1 prepared, with the marketplace
- **Changed:** version 1.1.1. It holds the marketplace (PR 123) and the "Open from cloud" message (PR 121). Mico decided the marketplace goes into this version.
- **Live since 2026-12-24:** migration `20261224120000_marketplace.sql` and `delete-account`, both with Mico's OK.
- **Left:** the repository variable `MARKETPLACE` = 1 **before** the tag, or the build has no marketplace. Then the `v1.1.1` tag (Mico's typed OK) and the remaining launch steps in [[Marketplace v1]], section C.

## 2026-12-24 — Claude (Opus 5.6): marketplace in the app (Phase 11, stage 1)
- **Steps:** 11.2 (Cirku-web PR 12), 11.3, 11.4, 11.5, 11.7. The limits and the review queue of 11.6 are done; the smaller cloud space is not.
- **Changed:** Publish window, Market panel with My library, `cirku://market/<id>`, adding a circuit, world or code to an open project (user-only commands `add_content` and `remove_content`, one undo step). Off unless built with `VITE_MARKETPLACE=1`.
- **Verify:** `npx vitest run apps/desktop/src/services/market packages/project-api`. By hand: `npx supabase start`, put its address and publishable key and `VITE_MARKETPLACE=1` in `.env.local`, `npm run dev:web`.
- **Gotchas:** the password rules live twice, here (`services/market/secrets.ts`) and in Cirku-web (`lib/market/checks.ts`). `market_listings` reaches `market_profiles` in two ways, so queries must say `market_profiles!owner_id`.
- **Left:** launch steps in [[Marketplace v1]] section C, 11.8, cloud saves 500 MB to 100 MB.

## 2026-12-24 — Claude (Opus 5.6): marketplace plan (Phase 11)
- **Changed:** Phase 11 rewritten in three stages, ADR-109 and ADR-110, new [[Marketplace v1]], all approved by Mico. Marketplace tables, rules and file buckets in one migration, with tests; the storage cleanup and account deletion now cover marketplace files.
- **Left:** build stage 1. For subscriptions, Paddle's written answer. For paid sales: a registered business and PayMongo's approval.
- **Live project:** apply the migration and redeploy `delete-account`, then add each reviewer with `insert into public.market_reviewers values ('<user id>')`.
- **Gotchas:** clients never write marketplace tables directly, only through the `market_*` functions. A maker edits a submission (`market_versions`); approval copies it to the listing. Lemon Squeezy and Paddle, named in ADR-049, do not allow marketplaces.

## 2026-12-24 — Claude (Opus 5.6): shared project page shows the 3D view again
- **Bug:** the 3D area of every shared link (`/Cirku/p/?s=...`) was blank. `SceneView.vue` copied the saved camera with `structuredClone`, which refuses a Vue proxy (`DataCloneError`), so the 3D view never started. Same kind of bug as the model import in v1.0.0.
- **Changed:** branch `claude/project-thread-akhphm`, `apps/share-page` only: `copyCamera` in `viewModel.ts` (with a test); if the 3D view fails to start, the page now says so and opens the code; the app logo replaces the orange "C".
- **Checked:** production build in Chromium with a stand-in for the share function: the parking sensor, fire alarm, plant monitor and half adder templates. Not checked against the live share function.
- **Left:** merge. GitHub Pages publishes the page by itself; no app release is needed.
## 2026-12-24 — Claude (Opus 5.6): "permission denied for table projects" in Open from cloud
- **Changed:** branch `claude/project-thread-i3b7g0`, ADR-108: migration `20261224090000_table_grants.sql`; the dialog no longer says the cloud is empty when the list failed to load.
- **Checked:** all migrations on a plain Postgres 16 without the old default grants: saving works and listing gives the same error; with the new migration the owner's reads and changes work, and another user and signed-out visitors still see nothing.
- **Applied to the cloud project** 2026-12-24 with `npx supabase db push` (Mico's OK). A signed-out request to `projects` went from 401 / 42501 to 200.
- **Left:** open a cloud project in the app while signed in. `npm run test:rls` was not run (needs the local Supabase stack).

## 2026-12-24 — Claude (Opus 5.6): Docker for local development
- **Changed:** branch `claude/project-thread-w1zmgb`, ADR-107: `Dockerfile`, `compose.yaml`, `.dockerignore`, `tools/docker/`, "Run it with Docker" in `README.md`. Cirku-web has its own `Dockerfile` and `compose.yaml`.
- **Bug found and fixed:** the bundled AVR compiler lost its executable bit on Linux and macOS, so Arduino sketches did not compile there in a fresh install (seen in the v1.0.5 .deb). `prefetch-toolchains.mjs` gave fflate the file mode as an option, which it ignores. The CI cache key now includes that script, or CI would keep the old zip.
- **Repair:** at start, `bundle_archive::compiler_can_run` finds a compiler that an older version unpacked without the executable bit, and unpacks it again.
- **Left:** the fix must be on main before the `v1.1.0` tag to be in that release.
- **Gotchas:** the image build stops with a message when `git lfs pull` was not run.
- **Verify:** `docker compose up --build --watch desktop`, open the address in the README, place an Uno and press Run.

## 2026-12-24 — Claude (Opus 5.6): faster 3D view while running (v1.1.0)
- **Found by the lag test:** the 50-part test room ran at about 35 fps on High on Mico's laptop, with or without fire. `syncPlacedParts` runs for every simulation snapshot and called `syncWires`, which threw all wires away and built them again with new materials, so shaders compiled all the time. v1.0.5 has it too.
- **Changed:** branch `claude/project-thread-r30mmj`: `syncWires` in `packages/scene/src/SceneRig.vue` keeps the wires when nothing about them changed (`wireBatchKey`). `tools/perf/measure-sim-fps.mjs` now also measures from the camera saved in the project (before, it never showed the fires), takes one picture per view, counts the fires that still burn and puts the graphics setting back.
- **Checked:** in Chromium with drawing calls switched off (only the work of the processor counts), the same scene went from 27 to 70 fps, and new shaders per frame from 2.6 to 0. Colour, select, move, undo and delete of a wired part still redraw the wires.
- **Gotchas:** in the test room the ash under a fire looks ragged because the test rug is bumpy; that is not a drawing fault. The December numbers used another set of parts (the first 47 of the catalog), so do not compare them directly.
- **Lag test passed** on Mico's laptop: 89 to 144 fps on High, 106 at the worst fire scene with the camera in the smoke ([[Perf Check 50 Parts]]).
- **Left:** merge PR 118, then the `v1.1.0` tag on its merge commit, not on eca62fe (Mico's typed OK).

## 2026-12-24 — Claude (Opus 5.6): v1.1.0 prepared
- **Changed:** version 1.1.0 (PR 117), with everything since v1.0.5: logo (PR 112), templates (PR 113), water (PR 114), wire joints (PR 115), fire and smoke (PR 116). Mico decided on one release because the updates are large; v1.0.6, v1.0.7 and v1.0.8 are not released, whatever older entries say.
- **Left:** the lag test on Mico's laptop (section F of [[Fire and Smoke Simulation v1]]) must pass first; then merge, push tag `v1.1.0` on that merge commit (Mico's typed OK), publish the draft, merge the manual page in Cirku-web.

## 2026-12-24 — Claude (Opus 5.6): no Settings button in the top bar
- **Changed:** branch `claude/project-thread-81fe11`: the Settings button left of Help is gone (`TopBar.vue`). Mico found it redundant: the Cirku menu has the same **Settings…**, and Ctrl+, still works.
- **Left:** merge. It ships in v1.1.0 (Mico's choice), so the `v1.1.0` tag goes on a main that holds PR 118 and PR 119. After the release, merge the manual text (Cirku-web PR 10).

## 2026-12-23 — Claude (Opus 5.6): fire and smoke simulation (v1.0.8)
- **Changed:** branch `claude/project-thread-r30mmj`, ADR-106, [[Fire and Smoke Simulation v1]]. World panel → Fire and smoke (candle, small fire, smoke, burnable box, room, clearing), **Light**, **Put out** and **More smoke** during a run, **Can burn** in the inspector of an imported model. New parts: KY-026 flame sensor and MQ-2. MQ-135, DHT11/22 and light sensors read the fire. New template Fire alarm. New tools `add_/update_/remove_fire_item`, `set_smoke_room`, `burn` on `update_model`, `trigger_event` kind `fire`; skill section 3j. The web viewer shows fires unlit.
- **How:** engine in `packages/sim-core/src/world/fire.ts`, sizes and spreading in `packages/project-format/src/fire.ts`, sensors in `packages/parts/src/behaviours/fire.ts` and `gas.ts`, drawing in `packages/scene/src/fireVisuals.ts`, models in `tools/blender/cirku_parts/sensors_more.py`.
- **Gotchas:** flames write alpha only for blending, so the canvas alpha has its own blend factors, or the page shines through. `build_family.py` rewrites `assets-src/build_report.json` with only the parts it built: restore it.
- **Verify:** `npx vitest run fire Fire`. Seen in Chromium by day and at night; not run in the Windows app.
- **Left:** the lag test on Mico's laptop: `make-world-perf-project.mjs` with nothing, `--fire normal` and `--fire worst`, each with `measure-sim-fps.mjs`. Then merge, version bump to 1.0.8 after v1.0.6 and v1.0.7, and the manual page in Cirku-web.

## 2026-12-23 — Claude (Opus 5.6): wire joints on loose leads (v1.0.7)
- **Changed:** branch `claude/project-thread-00zgzt`, ADR-105, [[Wire Joints v1]]: `wireJoints.ts` in `packages/parts`, sleeve / bare tip and the smoother cable in `packages/scene/src/wireGeometry.ts` and `wireLayout.ts`, wire inspector, 2D view, circuit skill.
- **Gotchas:** two sleeves sit 1.6 mm apart on the pump, so the sleeve radius must stay under 0.8 mm.
- **Verify:** open the Greenhouse template and look at the pump, battery and relay. Seen in Chromium, not in the Windows app.
- **Left:** Mico checks the look; merge after the `v1.0.6` tag; no version bump in it.

## 2026-12-23 — Claude (Opus 5.6): water simulation (v1.0.6)
- **Changed:** branch `feat/water-simulation`, ADR-104, [[Water Simulation v1]]. World panel → Water (tanks, pots, taps, rain), **Draw hose** on pumps, taps, valves, flow sensors and tanks, live buttons during a run. New parts: water level sensor, float switch, rain sensor, 12 V water valve, flow sensor, turbidity sensor, salinity sensor. Plant monitor has a tank, a hose and a pot instead of a soil curve. New tools `add_/update_/remove_water_item`, `add_hose`, `remove_hose`, `set_rain`, `place_in_water`, and `trigger_event` kind `water`; skill section 3i. The web viewer shows water at rest.
- **How:** engine in `packages/sim-core/src/world/water.ts`, sensors in `packages/parts/src/behaviours/water.ts`, drawing in `packages/scene/src/waterVisuals.ts`, models in `tools/blender/cirku_parts/water.py`.
- **Verify:** `npx vitest run water plantMonitor WaterSection`. Seen in Chromium with a real pump, tap and rain run; not run in the Windows app.
- **Release:** version 1.0.6 is on this branch (logo PR 112, templates PR 113, water PR 114).
- **Left:** merge, push tag `v1.0.6` on that merge commit (Mico's typed OK), publish the draft, then merge the manual page and synced tutorials in Cirku-web.

## 2026-12-23 — Claude (Opus 5.6) — Cirku logo in the top bar (v1.0.6)
- **Changed:** branch `claude/project-thread-6h8291`: the orange "C" on the File menu button is now the app icon (`components/brand/CirkuLogo.vue`, used in `FileMenu.vue`). Asked for by Mico.
- **Checked:** in Chromium. Not run in the Windows app.
- **Left:** merge. The version bump and tag wait for the other v1.0.6 work (templates, water simulation). The share page and the website still use the orange "C".

## 2026-12-23 — Claude (Opus 5.6): starter templates follow the circuit-building skill (v1.0.6)
- **Changed:** branch `feat/template-circuits`. Half adder, Parking sensor, Smart room, Greenhouse, Plant monitor and ESP32 base are rebuilt after `skills/cirku-circuit-builder/SKILL.md`: small parts seated in the breadboard, wire colours by voltage, modules on their rated supply. Smart room has a lamp (LED) on its relay, Greenhouse a pump with battery and diode, Plant monitor a DHT22 pull-up and pump diode, the ESP32 base pump runs on 5 V (it had 12 V on a 3-5 V pump). The Pi camera ribbon ends at the camera connector. Every template opens with the camera on the circuit. Sketches and their fixtures did not change.
- **App fixes on the way:** `SceneRig` kept the old part's holes when the next project used the same part id for another part, so wires hung beside the breadboard; the PIR's OUT is 3.3 V in its manifest, so a PIR on 5 V no longer blocks Run on an ESP32.
- **How:** `TemplateBuilder.seat()` puts a leg in a named hole and throws if a leg misses or the hole is taken; `jumper()` is a flat wire between two holes; `view()` sets the opening camera.
- **Verify:** `npx vitest run apps/desktop/src/sim/templates`; the rules are in `templates.skill.test.ts`.
- **Left:** after the release, run `scripts/sync-from-app.mjs` in Cirku-web (the tutorials list parts and wires). Modules such as DHT22 and ESP32 still don't seat in a breadboard; the templates wire their pins, as the skill says.

## 2026-12-23 — Claude (Opus 5.6) — v1.0.5 prepared
- **Changed:** version 1.0.5 on branch `release/v1.0.5`. Contents since v1.0.4: PR 110 (buzzer sound rings sit on the buzzer).
- **Left:** merge, push tag `v1.0.5` on that merge commit (Mico's typed OK), publish the draft.
## 2026-12-23 — Claude (Opus 5.6) — buzzer sound rings drawn beside the buzzer
- **Changed:** branch `fix/buzzer-ring-offset`, for v1.0.5 (Mico). `applySoundRings` in `packages/scene/src/partVisuals.ts` measured the buzzer in scene coordinates but used the result as a position inside the part, so the rings were off by as much as the buzzer was from the middle of the scene. It now measures in the part's own space.
- **Verify:** `npx vitest run packages/scene/src/partVisuals.test.ts`. Compared before and after in Chromium with two buzzers (one turned) and buzzer states set by hand. Not run in the Windows app.
- **Left:** nothing; merged (PR 110).
## 2026-12-23 — Claude (Opus 5.6) — moving objects (v1.0.4)
- **Changed:** branch `feat/moving-objects`, [[ADR-103]], [[Moving Objects v1]]: World → Moving objects (person, car, ball, own 3D file), **Make it move** for imported models, real car in the Parking sensor template, tools `add_/update_/remove_moving_object`, version 1.0.4.
- **Fixed:** resuming or changing the speed of a person made them jump; a person who started paused still slid along the path.
- **Checked:** unit tests, the Parking sensor template with its firmware, and the World panel in Chromium (add, run, pause, speed, import an STL, undo, delete). Not run in the Windows app.
- **Left:** Mico tests and merges; tag `v1.0.4` (Mico's typed OK); then merge the manual pull request in Cirku-web (merging puts it live). Moving by hand during a run is left for later.
## 2026-12-23 — Claude (Opus 5.6) — v1.0.3 prepared
- **Changed:** branch `fix/new-project-scroll`: the template list in `NewProjectDialog.vue` scrolls inside the window (it was about 1,420 px tall, so the top and bottom were off screen on laptops); website address in the README; version 1.0.3.
- **Checked:** in Chromium at 1366×768 and 960×600 (the smallest window the app allows). Not run in the Windows app.
- **Website:** live at https://cirku-web.vercel.app; merges to `main` of Cirku-web deploy by themselves.
- **Left:** merge, push tag `v1.0.3` on that merge commit (Mico's typed OK), publish the draft. The rest of the README is still from Phase 0 (10.10). The old Pages site stays as it is.
## 2026-12-23 — Claude (Opus 5.6) with Orca workers "Joshua" (code) and "Ken" (text) — the rest of the manual
- **Changed:** repo Cirku-web, PR 2 (merged): 39 new manual pages (43 in total), 21 screenshots of v1.0.2 (`scripts/screenshots.mjs`), wiring and code on the 13 template pages, tests for broken links and pages missing from the sidebar. Outline and briefs are in that repo under `docs/manual/`.
- **Checked:** text against the v1.0.2 code; lint, types, tests, build; every manual and template page at three widths. Uno and ESP32 examples compile.
- **Not checked:** the Pico sketch is not compiled; no example was run in the app.
- **Left:** a screenshot of the packet list from the installed app (the World panel, compile error and Camera tab were added in PR 3); code explanations on template pages; 10.10, 10.11.
- **Found, not fixed:** `NewProjectDialog.vue` has no scrolling, so with 13 templates its top and bottom are probably cut off on small screens. The Network panel names the Pico W as a Wi-Fi board, but its Wi-Fi is not simulated.
## 2026-12-23 — Claude (Opus 5.6) and Orca worker "Joshua" — first version of the website
- **Changed:** repo Cirku-web, PR 1 (merged): Next.js site from the approved screens, four manual pages, 105 part pages, 13 template pages, search over all of them. Part data and pictures come from this repo through `scripts/sync-from-app.mjs`; run it again after parts change.
- **Checked:** lint, types, 25 tests, build; nine pages at five widths. Facts checked against this repo.
- **Written:** [[Manual Feature List v1]], the page list for the rest of the manual, from the app's code.
- **Left:** Vercel (set `NEXT_PUBLIC_SITE_URL`), forwarding the old Pages links, the rest of 10.2–10.12. The macOS "Open Anyway" steps are not tested on a Mac. 81 parts have no description in their manifest, so their pages have none either.
## 2026-12-22 — Claude (Opus 5.6) — Phase 10 changed to the website and manual
- **Changed:** [[Implementation Phases]] Phase 10 (steps 10.1–10.12 and exit gate), [[ADR-101]], a note on ADR-048, [[Open Questions]], [[00 Home]], 11.1 (marketplace joins the same website). New screens description [[Website and Manual v1]], drawn in Figma (page "Website (Phase 10)"); Next.js on Vercel ([[ADR-102]]). Branch `plan/phase-10-docs`. Plan only, no docs pages or code.
- **Left:** Mico's approval of [[Website and Manual v1]]. Phone screens not drawn (Figma monthly call limit). Cloud features stay as they are ([[Open Questions]]). The site still shows the "Use my own Supabase" stub (removed in 10.12).
## 2026-12-22 — Claude (Opus 5.6) — Custom controls and onboard potentiometers built (v1.1.0)
- **Branch:** `feat/custom-controls`, [[ADR-099]], screens and rules in [[Custom Controls v1]] (section G = onboard potentiometers, added by Mico the same day). Up to date with main, including PRs 100 and 101 (v1.0.1).
- **Built:** `controls` in the part manifest, `inputs.controls` in scripts, *Connect two pins* and *Set a pin's voltage* without a script; Controls section and Potentiometer item in the Part Builder; controls and screws in the inspector and on the 3D model; copies keep the controls of the original; `controls`, `set_control` and `screw` for outside AIs; LM2596 output and LCD contrast now simulate.
- **Tests:** `simSessionCore.controls.test.ts` (12-key keypad and joystick on an Uno), `simSessionCore.trimmers.test.ts`, `trimmers.test.ts`, `partControls.test.ts`, `partControlsView.test.ts`, `exampleParts.test.ts` (checks `examples/custom-parts/` against the building guide).
- **Seen running** in Chromium (`npx vite --port 1420` in `apps/desktop`): PIR screws, the builder's Controls section, an own part on an Uno (press, potentiometer to `analogRead`, tap), a copied push button. Not run in the Windows app.
- **Not run in the cloud sandbox:** Pi camera tests (numpy/OpenCV download is blocked there); CI runs them.
- **Left:** Mico to test and merge; dragging a knob on the model and clickable spots in the 2D view are not in this version.
- **Gotchas:** a pin's own `voltage` used to win over a regulator's `vout`; MQ-135's model has no screw, so its threshold is in the inspector only.
## 2026-12-22 — Claude (Opus 5.6) — Custom controls plan (v1.1.0)
- **Written:** [[Custom Controls v1]] (screens A–F, steps CC.1–CC.7) and a v1.1.0 section in [[Implementation Phases]], branch `plan/custom-controls`. No code.
- **Left:** Mico's OK on the screens, then CC.1. CC.5 waits for the v1.0.1 RFID work, which adds Tap / Hold controls to the same inspector code.
## 2026-12-22 — Claude (Opus 5.6) — custom part scripts never ran, keypad missed fast scans
- **Bugs (both in v1.0.0):** (1) the behaviour script of a custom part stopped with "the script is not running" on every Run: the session steps all parts once at t = 0, before `bootGuests()` started the script worker. (2) A matrix keypad did not answer sketches that read the columns right after pulling a row low (what the `Keypad` library does): board pins joined by a key only followed each other at the next solve, up to 4 ms later.
- **Changed:** branch `fix/live-scripts-and-keypad`: `scriptHost.ts` returns no output until its worker has started; `simSessionCore.ts` passes a level on at once between pins of one board on a net that only the board drives (`#followLinkedPins`).
- **Checked:** `simSessionCore.inputs.test.ts` fails on main and passes here (real Uno sketch, `fixtures/custom-controls-uno`, also used by the v1.1.0 custom controls work). All `apps/desktop/src/sim` tests pass except the 5 Pi camera ones that need the numpy/OpenCV download. Not run in the Windows app.
- **Left:** merge into v1.0.1 (Mico decides).
## 2026-12-22 — Claude (Opus 5.6) — RFID, MQ-135 and IR obstacle sensors work
- **Branch:** `feat/rfid-gas-ir-sensors`, [[ADR-098]], UI in [[RFID Gas IR UI v1]] (approved). For v1.0.1 with the import fix.
- **Built:** RC522 on Uno, Mega, ESP32, NodeMCU, Pico and Pi; cards tapped by dragging or from the inspector; MQ-135 with a gas slider and curves; IR obstacle with a 3D beam; `MFRC522` library bundled; circuit skill section 3g.
- **Tests:** `simSessionCore.rfid.test.ts` and `simSessionCore.gasIr.test.ts` run real compiled sketches (sources beside the fixtures), `gasIrRfid.test.ts`, `RfidSection.test.ts`, ERC test.
- **Seen running** in Chromium (`npm run dev:web`, prebuilt firmware): tap, hold, drag onto the reader, reader tile, gas slider, obstacle switch and beam, Stop puts cards back. Not run in the Windows app.
- **Not run in the cloud sandbox:** 8 Pi camera tests (numpy/OpenCV download is blocked there); CI runs them.
- **Left:** Mico to test, merge, then release v1.0.1.
- **Found, not fixed:** `CirkuViewport.vue` does not forward `selectWireBend`, `wireBendsCommit` and `selectedWireBendIndex` to `SceneRig`, so dragging wire bend handles in 3D probably does not save.
- **Gotchas:** the Pico's USB `Serial` is not simulated, sketches need `Serial1`.
## 2026-12-22 — Claude (Opus 5.6) — 3D model import fails in v1.0.0
- **Bug:** File → Import 3D model showed "Failed to execute 'postMessage' on 'Worker': [object Object] could not be cloned" for every file. `ModelImportDialog.vue` passes `orientationDeg` from a Vue `ref`, a reactive proxy, and `postMessage` cannot clone proxies.
- **Changed:** branch `fix/model-import-clone`: `packages/scene/src/modelImportClient.ts` sends a plain copy; new `modelImportClient.test.ts` runs the worker path with real clone rules (Node tests used the direct path, so they missed it).
- **Checked:** production build in Chromium with the app CSP: the error shows without the fix; with it `perf-room.glb` imports, rotates and renders. Not run in the Windows app. In the cloud sandbox 9 tests cannot run (numpy/OpenCV download blocked, breadboard `.glb` is an LFS pointer).
- **Left:** merge, then a release with the fix (Mico decides on v1.0.0 / v1.0.1).
- **Gotchas:** anything sent to a worker must be plain data; copy values that come from a `ref` or a store.
## 2026-12-21 — Claude (Opus 5.5) — 9.16 templates checked
- **Checks (Andrei, 450020d):** typecheck, lint, prettier, full `npm run test` (1360 passed), `cargo check` + `cargo test --lib` (60 passed) and the Windows debug build pass. Phase 9 exit gate (`apps/desktop/src/sim/phase9.exitGate.test.ts`): all 6 items pass.
- **Not done:** screenshot `06 Design/assets/phase9-templates.png` of the New project dialog. The File menu does not open under background control and the full-screen approval for Ctrl+N got no answer, so it waits for Mico. No template has been opened in the app yet.
- **Left:** Sense HAT orientation while running (not small), datasheet view in the parts panel (new UI, ADR-015), 9.15 review sheets, then v1.0.0.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 9 templates (9.16), exit gate, datasheets, skill
- **Branch:** `phase-9/templates` (from `origin/phase-9/cameras`), ADR-097. Phase 9 is built; next come Mico's review of the review sheets (9.15) and the v1.0.0 release.
- **Templates (9.16):** nine new cards in the New project dialog (`services/templates/`: sensorShieldServo, lcdKeypadMenu, motorShieldCar, ethernetWebServer, esp32BasePump, senseHatWeather, esp32CamStream, piCameraMotion, halfAdder). Firmware in `firmwarePhase9.ts`, binaries by `node tools/templates/build-fixtures.mjs` (needs Zig via `CIRKU_ZIG`, arduino-cli + `arduino-data` copied from the main checkout). `TemplateBuilder` gained `mounted()` / `tilted()`. Cameras stand on their edge, lens along +Z, a person walks past.
- **Tests:** `sim/templates.phase9.test.ts` (44: structure, mounts fit, no overlap, no Problems, + sensor shield servo, LCD menu with RST, motor car, ESP32 pump relay and servo) and `sim/phase9.exitGate.test.ts` (6, one per exit-gate item), helper `sim/templateHarness.ts`; `packages/parts/src/phase9Datasheets.test.ts` (46); `guide.test.ts` extended.
- **Exit gate results:** ESP32-CAM streams valid JPEGs 320x240 and the same seed gives the same hashes: pass. Pi OpenCV flags the walking person (x moves left to right): pass. Half adder truth table (00, 10, 01, 11): pass. Stacked Uno + Ethernet + sensor shield page shows the DHT22 reading (23 C / 45 %, same as Serial): pass. Sense HAT reads 23 C and shows 2 then 3 on the matrix: pass. ESP32 base servo moves 0 to 180 and stays dead without 12 V: pass.
- **Fixes found by the templates:** sensor shield `I2C_GND` / `SER_GND` and motor shield `EXT_PWR_GND` now ground pins; servo `SIG` is an input (ERC no longer flags a servo on an ESP32). LCD keypad shield RST resets the host board.
- **Datasheets:** all 24 Phase 9 parts had `info`; four shield/HAT datasheets lacked a "how it connects" note (added). The parts panel shows no datasheet UI (never did): a panel view needs Mico's approval, not built.
- **Skill:** `skills/cirku-circuit-builder/SKILL.md` section 3f + common mistakes (served by `get_building_guide`); Skills Index row updated.
- **Ticked:** 9.16 and 9.9 (chip inspector complete against section A; gate output into an Arduino input has no test of its own).
- **Skipped:** Sense HAT live orientation (not small: needs part transforms in the world sync; Move/Rotate are locked while running anyway).
- **Not run / for Andrei:** full `npm test`, `cargo check`, the Blender build and the desktop build; none of the templates was opened in the app (layout checked by numbers). The Pi tests download numpy/OpenCV from the CDN on first use.
## 2026-12-21 — Claude (Opus 5.5) — cameras 9.1–9.6 checked and ticked
- **Merge:** `origin/phase-9/boards` (main with PR 92) merged into `phase-9/cameras` without conflicts (3aeeeb9).
- **Checks (Andrei, 3aeeeb9):** typecheck, lint, prettier, full `npm run test` (1263 passed), `cargo check` + `cargo test --lib` (60 passed), Blender build of esp32_cam / picam_v2 / picam_v3 and the Windows debug build all pass. Ticked 9.1–9.6 in [[Implementation Phases]].
- **Screenshot:** `06 Design/assets/esp32-cam.png` (ESP32-CAM seated on its ESP32-CAM-MB base, opened from a project file in the debug build, not run; the Camera tab shows in the bottom bar). Review sheet: `06 Design/assets/cameras-review-sheet.png`.
- **Left:** streaming real 3D renders, webcam, video file, Pop out and the numpy/OpenCV download (CSP `connect-src` now allows `https://cdn.jsdelivr.net`) have not been seen in the app; Ethernet shield SD slot still a stub; no `esp_http_server` / `frame2jpg`. 9.15 waits for Mico's review of the review sheets; 9.16 templates not built.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Cameras stage 2 (9.2, 9.4, 9.5, 9.6)
- **Steps:** 9.2 (webcam / file sources), 9.4, 9.5 (Camera tab, section C of [[Phase 9 UI v1]] as written), 9.6, on branch `phase-9/cameras`, ADR-096. Boxes in [[Implementation Phases]] **not ticked**. Also done: the viewport hookup that stage 1 left open.
- **Built:**
  - `packages/scene`: `SceneRig` feeds `CameraFramePump.tick` from `onBeforeRender` (preview of the camera the panel shows, Low/Medium caps, backs off when slow), exposes `renderCameraFrame` for the simulation's requests, draws the view cone of a selected camera (`viewConeSegments`), hides editor furniture while a camera renders.
  - `sim-core/camera/hub.ts` (`CameraFrameHub`): picture source per camera, lockstep renderer through the mailbox `onRequest`, live mailbox for webcam / file, `sourceInfo()`. Worker: `setCameraRequester` / `answerCameraFrame` (sim waits ≤ 250 ms for the answer), `pushCameraFrame` goes to the live mailbox.
  - Pi: `picamera2` / `libcamera` Python stand-ins, `PiCamera` host side (`picam_info`, `picam_capture`), 32 MiB channel for a Pi with a camera, camera part mounted on the CSI ribbon found by `mountedDescendants`. numpy + opencv-python are loaded from the Pyodide CDN on first use (not bundled): `piPackagesFor`, `PiPackagesDialog` + `stores/piPackages.ts` ask once, CSP `connect-src` got `https://cdn.jsdelivr.net`.
  - App: `stores/camera.ts`, `services/cameraPanel.ts` / `cameraFeed.ts` / `pngEncode.ts`, `components/camera/*` (panel, picture, info, pop-out), `inspector/CameraSection.vue`, Camera bottom tab, `composables/useCameraRuntime.ts`, `picture_source` property on the three camera parts.
  - API: test report has `deterministic` and `nondeterministicSources` (host `cameraSources`); `tools.json` regenerated. Skill section 3e updated.
- **Tests (headless):** `emulators/src/pi/piCamera.test.ts` (real Pyodide + OpenCV: motion detector flags the walker moving right, shapes of `capture_array` for preview / RGB888 / custom size, `capture_file` jpg + png, no camera, not started, too big), `apps/desktop/src/sim/simSessionCore.camera.pi.test.ts` (**exit gate part 2**: Pi 4 + Pi Camera v2 on `pi_csi` running the OpenCV script; 3D-scene source path with a lockstep renderer: same seed same hashes, frames at 11 ms sensor periods of simulated time, other seed differs; webcam / file marks the source non-deterministic), `simWorkerApi.lockstep.test.ts`, `project-api/cameras.test.ts` (report flag), `cameraPose.test.ts` (cone), component tests `CameraPanel.test.ts`, `CameraSection.test.ts`, stores `camera.test.ts`, `piPackages.test.ts`, services `cameraPanel`, `cameraFeed`, `pngEncode`. OpenCV does load under vitest (Pyodide fetches the wheels from the CDN once and caches them), so no numpy-only fallback was needed. Lint (eslint on touched packages), `vue-tsc`, prettier and these suites pass (desktop components/stores/services: 518 tests). **Not run:** the full suite, root lint / typecheck, cargo, the app.
- **Choices:** see ADR-096 (Camera tab hidden until a camera exists; preview renders while idle; lockstep is one frame behind and ignores the graphics level; Snapshot via save dialog in the project's folder; numpy/OpenCV downloaded, not bundled).
- **Not done / for Andrei:** nothing of WebGL rendering, webcam, video file, pop-out or the CDN download in WebView2 was seen (try: place an ESP32-CAM on its base, open the Camera tab, run; pick Webcam and refuse; pick a video; Pop out; run a Pi + Pi Camera with an OpenCV script with and without network). The `cdn.jsdelivr.net` download needs the CSP change in a real build.
- **Gotchas:** `npx prettier --write apps/desktop/src` is safe (only formats); the Pi guest reply for `picam_capture` is base64 in JSON (big sizes are slow). `tools.json` is rewritten with `CIRKU_WRITE_MCP_TOOLS=1 npx vitest run src/mcpTools.test.ts` in `packages/project-api`.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Cameras stage 1 (9.1, 9.2 scene source, 9.3)
- **Steps:** 9.1, the 3D-scene source of 9.2, and 9.3 on branch `phase-9/cameras` (from `phase-9/boards`), ADR-095. Boxes in [[Implementation Phases]] **not ticked**. Stage 2 (new chat): 9.4 Pi camera + OpenCV, 9.5 Camera panel UI, webcam/file sources, 9.6.
- **Built:** frame pipeline types in `@cirku/parts/camera`; in `sim-core/camera` a JPEG encoder, `TestPatternSource` (headless frames: deterministic software room picture, seed + sim time only), `CameraFrameMailbox`, `VirtualSdCard`; ESP32 HAL `esp_camera`, `sensor_t`, `WiFiServer`, `WebServer`, `SD_MMC`; parts `esp32_cam`, `picam_v2`, `picam_v3` with Blender models (all "ok": true) and `pi_csi` mount; session wiring + default sketch; `CameraSceneRenderer` / `CameraFramePump` / `lensWorldPose` in `packages/scene`; worker `pushCameraFrame`; skill section 3e; example `examples/esp32-cam-stream`. Review sheet: `06 Design/assets/cameras-review-sheet.png`.
- **Tests (headless):** `emulators/src/esp32/esp32Cam.test.ts` (MJPEG over the virtual network, valid 320x240 JPEGs, same seed same hashes, SD photo reads back, 0x105 without camera), `apps/desktop/src/sim/simSessionCore.camera.test.ts`, `packages/project-api/src/cameras.test.ts`, `packages/parts/src/cameras.test.ts`, `sim-core/src/camera/camera.test.ts`, `scene/src/cameraPose.test.ts`. Per-package typecheck, eslint and these tests pass. **Not run:** full suite, root lint/typecheck, cargo, the app.
- **Not done:** the pump is **not hooked into the viewport render loop** (`SceneRig.vue` has `useTres` renderer/scene and `onBeforeRender`; feed `CameraFramePump.tick` from there and call `pushCameraFrame`), WebGL path never run; Ethernet shield SD slot not wired; image controls not applied. See ADR-095.
- **Gotchas:** `assets-src/build_report.json` is rewritten by Blender builds: restore, do not commit. `package-lock.json` shows an unrelated change: not committed.
## 2026-12-21 — Claude (Opus 5.5) — 9.12–9.14 checked and ticked
- **Checks (Andrei, 3993c0a):** lint, prettier, full `npm run test` (1171 passed), `cargo check` + `cargo test --lib`, Blender build of the 8 new ids pass. Typecheck and the Windows build failed on two read-only assignments in `simSessionCore.hats.test.ts`; I fixed the test (no product change), then typecheck, that test file (8/8) and the Windows debug build passed. Ticked 9.12, 9.13, 9.14 in [[Implementation Phases]].
- **Screenshot:** `06 Design/assets/sense-hat.png` (Pi 4 with a Sense HAT seated on the 40-pin header, opened from a project file in the debug build, not run). Review sheet: `06 Design/assets/boards-review-sheet.png` (8 boards, no labels).
- **Left:** nothing seen running in the app (Ethernet web server, base board servo, Sense HAT matrix); a mounted board without power keeps running its firmware; IMU follows the part rotation only at run start; Ethernet shield untested on the Mega, SD slot a stub; no starter templates yet (9.16). Cameras (9.1–9.6) are the next Phase 9 job.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Raspberry Pi HATs (9.14)
- **Step:** 9.14, branch `phase-9/boards`, ADR-094. Box in [[Implementation Phases]] **not ticked**. No new screens (mounting UI reused).
- **Built:** Pi 4 B / Pi 5 host `pi_40pin`; parts `hat_sense`, `hat_relay_3ch`, `hat_motor_pca9685`, `hat_gpio_breakout` with Blender models (`tools/blender/cirku_parts/hats.py`, all `"ok": true`); I2C slave hook in the part bridge; `mount.ribbon`; Python `sense_hat`, `board`, `busio`, `adafruit_pca9685`, `adafruit_motor`, `adafruit_motorkit`; skill section 3d. Review sheet of all new boards: `06 Design/assets/boards-review-sheet.png` (shield_ethernet, three bases, four HATs; no labels).
- **9.13 fix:** `tinyGuest.ts` deleted; `simSessionCore.bases.test.ts` now loads real Zig-compiled `.wasm` fixtures with the `.ino` beside them (`fixtures/base-boards/`). The servo is a bit-banged pulse train (HAL has no timers/`Servo`).
- **Tests:** `packages/parts/src/hats.test.ts`, `packages/project-api/src/piHats.test.ts`, `apps/desktop/src/sim/simSessionCore.hats.test.ts` (real Pyodide: room temperature on the matrix follows the world, joystick events, relay HAT, MotorKit throttle, breakout GPIO17 on its strip, wrong host on an Uno). Lint, typecheck, prettier and tests of parts, project-api, scene, desktop services/inspector pass. **Not run:** emulators/sim-core full suites after the bridge change, full suite, cargo, the app, models in the viewport.
- **Choices:** HATs in `shields`; relay HAT active low; one stepper + two DC motors; IMU static at run start.
- **Gotchas:** `assets-src/build_report.json` is rewritten by every Blender build: restore it, do not commit. Blender `contact_sheet.py` needs absolute quoted paths.
- **Next:** 9.15/9.16 templates.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — ESP32 and NodeMCU base boards (9.13)
- **Step:** 9.13, branch `phase-9/boards` (merged `origin/main` first; the `9.13-wip` stash, the multi-output regulator in `netSolver.ts`, is committed and the stash dropped), ADR-093. The box in [[Implementation Phases]] is **not ticked**: 9.13 is done once Andrei passes it. No new screens (the section B mounting UI is reused, [[Phase 9 UI v1]]).
- **Built:** parts `base_esp32_38` (G-V-S on every GPIO, DC jack + screw terminal, 5 V / 3.3 V rails, takes the 30-pin DevKit, header `esp32_devkit_30`), `base_nodemcu` (6–24 V), `base_esp32cam_mb` (USB programmer base, host data only; the ESP32-CAM link is in ADR-093 for the camera job). Models `tools/blender/cirku_parts/bases.py`, registered in `build_family.py`; all three print `"ok": true` (Blender 5.3, exit 0). `esp32_devkit_v1` / `esp8266_nodemcu` got a `mount` block (also generated by `devboards.py`, their models are unchanged). Solver: multi-output regulator, the regulator input may be any of the tied input pins, `mount.hostPowered` turns the board's own 5V/3V3 sources off while mounted. Datasheet `info` is in each `part.json`. Skill `skills/cirku-circuit-builder/SKILL.md` (`get_building_guide`): Ethernet shield, base boards, and the sensor shield S pin is `Dn` (the old text said `Dn_S`).
- **Tests (headless):** `packages/project-api/src/baseBoards.test.ts` (mount/unmount, move with base, 12 V and 9 V rails, terminal = jack, no power, wrong host, one board per header, NodeMCU reads a pin, 24 V) and `apps/desktop/src/sim/simSessionCore.bases.test.ts` (exit gate: ESP32 in the base on 12 V drives a servo on the D4 G-V-S header from the 5 V rail, angle 130–155°; unpowered base leaves the servo at rest; NodeMCU on 9 V reads HIGH). The guest firmware is hand-assembled (`apps/desktop/src/sim/fixtures/tinyGuest.ts`): no zig/compiler here, and the ESP32 HAL has no `Servo` library.
- **Checks run:** `npm run lint`, `npm run typecheck`, prettier on touched files, vitest for `packages/parts`, `project-api`, `sim-core`, `scene`, `apps/desktop/src/services` and the new session test (all pass). **Not run:** full suite, cargo, the app, a look at the models in the viewport (only the thumbnails).
- **Gotchas:** "unpowered" is electrical only: firmware keeps running on an unpowered mounted board (no board is power-gated). A pin that no wire or contact references has no net (`getPinNet` is undefined), so tests need a load. `V` of every header is the 5 V rail (no 3.3 V jumper). LFS holds the `.glb`, `.blend` and texture files.
- **Next:** 9.14 Pi HATs (header `pi_40pin` is data only), then 9.15/9.16 (templates: ESP32 base + 12 V pump). The ESP32-CAM part must declare the `esp32cam_mb` mount (ADR-093).
## 2026-12-21 — Claude (Opus 5.5) — One thing per hole + zoom FPS (PR 92)
- **Steps:** bug fixes, no phase step. Branch `fix/shared-holes-zoom-fps`.
- **Changed:** part legs can no longer go into a breadboard hole / header socket that already has a wire end or another leg (`collectTakenHoles`, `findTakenHoleContacts`, `blockedHoles` option in `packages/parts/src/breadboard.ts`; guards on drop, slide, gizmo and group move in `SceneRig.vue`, toast via `moveRefused`). Zoom FPS: OrbitControls fires start/end per wheel step and each saved the camera, replacing the project and rebuilding nets/occupancy/parts/all wires; camera now saved 300 ms after the view stops, and `projectStore.parts/wires/circuit` are stable slices for costly computeds.
- **Gotchas:** read `projectStore.circuit` (not `projectStore.project`) in anything costly; camera moves replace `project`. AI `move_part`/`add_part` are not guarded (Problems still flags the overlap).
- **Verify:** CI green. In the app: scroll-zoom on a busy board stays smooth; dragging a resistor onto a wired hole snaps aside or goes back with a toast.
## 2026-12-21 — Claude (Opus 5.5) — 9.12 checked; paused for the day
- **Checks on `phase-9/boards`:** typecheck, lint, prettier and the full `npm run test` pass (1127 passed). Fixed 3 failures from 9.12: `chip` / `sd_slot` had no property metadata (`propertyMeta.ts`), and the PubSubClient vendored into `arduino-libraries` for the Ethernet shield shadowed the ESP32/ESP8266 HAL's own `PubSubClient.h` (ESP-01 MQTT test failed to compile: no `Client.h`). Both the test build (`esp32-hal/build.mjs`) and the app (`esp32_hal.rs` `collect_libraries`) now skip `HAL_PROVIDED_HEADERS`; `cargo test --lib esp32_hal` passes. Not run: full `cargo check`, Blender build of `shield_ethernet` by Andrei, Windows build, the app.
- **Next:** 9.13 (stash `9.13-wip` in the Boards worktree holds the multi-output regulator), then 9.14. Mico paused work after 9.12 ("pause it, I will go home"). 9.12 not ticked until Andrei's full run and an in-app look.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Ethernet shield and base boards (9.12, 9.13)
- **Steps:** **9.12 built** on branch `phase-9/boards` (ADR-092). **9.13 not started** (Mico stopped it: "finish ONLY 9.12"); 9.13 and 9.14 are next. Boxes not ticked.
- **Built:** W5100 chip emulation + SPI on `AvrEmulator`, `EthernetShieldNet` (DHCP, DNS, MQTT/HTTP bytes <-> network messages, real-internet bridge), wired stations in `NetworkModel`, `Ethernet` 2.0.2 + `PubSubClient` 2.8 vendored, `shield_ethernet` part and Blender model (`build_ethernet_shield`, built ok), session wiring, Network panel/inspector show MAC + IP.
- **Tests:** `packages/emulators/src/ethernetShield.test.ts` (web server answers an HTTP client after DHCP, MQTT publish reaches the broker with a static IP, EthernetClient + DNS gets an answer from the mock, no router = DHCP failed), `apps/desktop/src/sim/simSessionCore.ethernet.test.ts` (same through the session; Network state has MAC/IP), `packages/parts/src/ethernetShield.test.ts` (D10 conflict with LCD keypad and motor shield). Lint, typecheck and these plus sim-core / network panel tests pass. Full suite, cargo check and the app not run.
- **Not done:** SD slot is a stub; shield not seen in the app; not in `get_building_guide` / skills yet; no Ethernet template; the Mega is untested (SPI vector 0x30 is from the datasheet).
- **9.13 leftovers:** nothing committed. The multi-output regulator in `netSolver.ts` (a base board's 5 V and 3.3 V rails from one DC input, `properties.regulator`) is in `git stash` named `9.13-wip`. Plan for 9.13: base parts category shields, `connectivity: groups` for the G-V-S ties, DevKit/NodeMCU get `mount` specs for new headers `esp32_devkit_30`/`nodemcu_30` offered by the bases (the 38-pin base also takes the 30-pin DevKit), ESP32-CAM-MB as base only.
- **Gotchas:** `npm ci` can fail on Windows with ENOTEMPTY in node_modules (delete `node_modules`, run again). The Ethernet library assumes `Sn_TX_WR` reads the value of the last SEND. `git checkout -- .` once wiped my uncommitted edits; I redid them.

## 2026-12-21 — Claude (Opus 5.5) — Mounting checked and ticked (9.10, 9.11, 9.17)
- **Steps:** Andrei passed `fc4b397` (typecheck, lint, prettier, 1115 tests, cargo check, Blender build of the 5 shields and 2 buttons, Windows debug build). Ticked 9.10, 9.11 and 9.17 in [[Implementation Phases]]. 9.10 covers Uno/Mega hosts only; Pi HAT and ESP32 base-board hosts come with 9.13/9.14 (header data exists). 9.15 has the 5 shield models; the 9.12–9.14 boards still need theirs.
- **Screenshot:** `06 Design/assets/shield-mounted.png` (LCD keypad shield seated on an Uno, opened from a project file in the debug build; inspector not shown).
- **Left:** nobody has dragged a shield in the running app yet (ghost snap, red tip, Alt-drag unmount, stack list); RST on the LCD keypad shield is drawn but does not reset the host; no relay click sound; motor shield has no moving part; branch also carries the unmerged `phase-9/logic-ics` (PR 91), so merge PR 91 first.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Mounting UI (9.17 section B) and shield visuals
- **Steps:** [[Phase 9 UI v1]] section B (9.17) as written, plus three stage-1 gaps, branch `phase-9/mounting` (from 1263460). Boxes in [[Implementation Phases]] are **not ticked**. Section C (camera) not built.
- **Changed:**
  - Scene (`packages/scene`): new props `mountTargets` / `mountLinks` and event `placingMountChange` (`ViewportMountTarget`, `ViewportMountHit`, `ViewportMountLink` in `camera.ts`). `SceneRig.updateMountGhost`: pointer over a host (raycast) → ghost snaps to the header pose with an orange outline box on the host; red outline when it does not fit, ghost placed 8 cm beside the host. Mounted boards follow their host in gizmo, group and slide drags (`captureMountFollowers` / `updateMountFollowers`), get no gizmo, and slide off only with Alt held.
  - Desktop: `services/mountTargets.ts` (what a dragged board can land on, tips "This shield fits Uno and Mega", "Nothing can stack on the …", "… already has … on it"), `services/mountInspector.ts` (stack, pins used, conflicts), `types/mounting.ts`, `components/inspector/MountSection.vue` (Mounted on, stack list, pins used with red dots + Problems link, Unmount), editor store `placingMount`, `usePartDrag` runs `add_part` with `mountOn` when the ghost snapped, cursor tip in `ViewportContainer`, Alt-drag of a mounted board runs `unmount_part` with the dropped transform, position/rotation fields of a mounted board are disabled. `Breadboard2DView` + `buildPart2DLayouts`: a mounted board is a dashed amber outline with its name on its host; header pins take the host's pin positions (wires end in the right place).
  - Group move: `buildMoveSteps(changes, parts)` drops mounted boards; align, distribute and move-to ignore them (`selectionCommands.ts`).
  - Visuals: `relay_bank` → `relayState.channels` (LEDs `light_k1..4` + power), `motor_shield` → power LED (`viewportVisuals.ts`); `SceneRig` presses keys on `shield_lcd_keypad` (nodes `ctrl_key_<NAME>`, `ctrl_reset` = key `RST`). `rootPin` is now exported from `packages/parts/src/mounting.ts`.
- **Choices where section B was open:** the "header outline" is an outline box round the whole host board (orange fits, red does not); a header already holding a board is red with "<host> already has <board> on it"; only boards and expansion boards count as hosts, over a breadboard or any other part a shield places normally; the stack list shows top first ("Relay shield → Motor shield → Uno"), also for the host; Unmount button only on a mounted board; Alt-drag works with the Move tool; in 2D the outline is selectable by its stroke only. The ESP32-onto-base-board direction uses the same code (a board whose `mount.header` a host offers) but no base board exists yet.
- **Tests:** `mountTargets.test.ts`, `mountInspector.test.ts`, `MountSection.test.ts` (stack pick, Problems link, one-step Unmount and undo, disabled position fields), group move / align in `selectionCommands.test.ts`, `breadboard2dLayout.test.ts`, `editor.test.ts`, `viewportVisuals.test.ts`, `partVisuals.test.ts`. Lint, typecheck, prettier, and the scene, parts and touched desktop tests pass.
- **Not done / for Andrei:** nothing was seen in the running app (ghost snap, outline colours, tips, Alt-drag, follow-the-host drags and the 2D outline are untried in WebView2); `SceneRig` has no component test (no WebGL in tests), so that part rests on typecheck and the pure services. No separate relay click: the relay shield only has the per-channel LEDs (the existing relay part has no click either). The motor shield has no moving part, only its power LED. The RST key of the LCD keypad shield is drawn pressed but does not reset the host. No Pi HAT or ESP32 base host. Run: `npm ci`, lint, typecheck, `format:check`, `npm test`, then try dragging a shield onto an Uno, a Pi, and a sensor shield.
- **Next:** Mico ticks 9.10/9.11/9.17 B after Andrei passes; then 9.12 onwards and section C.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Mounting and Arduino shields (9.10, 9.11) stage 1
- **Steps:** 9.10 (mounting system) and 9.11 (five shields) on branch `phase-9/mounting`, ADR-091, **no UI** (the mounting UI is stage 2, [[Phase 9 UI v1]] section B). Boxes in [[Implementation Phases]] are **not ticked**: Andrei ticks them after the full suite and the Blender build. Also fixed the `button_6x6` breadboard short (separate commit).
- **Merge:** `origin/phase-9/logic-ics` was merged into this branch before I started (it brings ADR-090 and the gate ICs). That merge had committed conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) in `Decisions.md` around ADR-090 / ADR-089; I resolved them keeping both ADRs (commit `docs(vault): remove leftover merge markers in Decisions.md`).
- **Changed:**
  - Format: `PartInstance.mount {hostId, header}`, schema version 2, migration 1 → 2 (only the number), tests for round trip and a v1 file.
  - Engine: `packages/parts/src/mounting.ts` (header offers, `computeMountContacts`, `checkMounts`, `retargetMounted`); `solveCircuit` adds the mount contacts, so a shield's pins are in the host's nets with no wires; Problems `mount_wrong_host`, `mount_voltage_mismatch`, `mount_pin_conflict`.
  - project-api / MCP: `add_part` `mountOn`, `mount_part`, `unmount_part`, hidden `restore_mount` (undo/redo); `remove_part` / `restore_part` keep mounts; `get_project` has `mountedOn`; `tools.json` regenerated; `skills/cirku-circuit-builder/SKILL.md` section 3b.
  - Shields in `packages/parts/src/shields/` (part.json, model.glb, thumbnail), behaviours in `behaviours/shields.ts`, models from `tools/blender/cirku_parts/shields.py` (all 5 `"ok": true`), sheet `06 Design/assets/shields-review-sheet.png`.
  - Bug fix: `button_6x6` / `button_12x12` pins were 5.08 mm apart across the channel, so a seated button shorted pins 1 and 3. Pins 1+2 and 3+4 are now on rows e and f (7.62 mm); model and `KNOWN_THROUGH_HOLE_PINS` agree. Test in `netSolver.test.ts` (fails with the old offsets).
- **Tests:** `project-format` (round trip, migration), `project-api/mounting.test.ts` (18: mount/unmount/undo, cascade move, net mapping, conflicts, wrong host, voltage both ways, save/load, v1 file), `emulators/shields.test.ts` (LCD text + A0 reading of every key, motor forward/backward through the 595, no motor power, sensor shield + servo; prebuilt `.hex` with the `.ino` beside them in `emulators/src/fixtures`). Lint, typecheck and the tests of parts, project-format, project-api, sim-core, emulators and the desktop app pass here.
- **Choices where the brief was open:** child keeps a world transform and the host cascades a rigid delta; `move_part` on a mounted board is refused (stage 2 group move must skip mounted boards); a wrong host is allowed but shown as a Problem; the motor shield has its own copy of the 595 rules (not `LogicIcEngine`); relay shield K1 = D7 … K4 = D4; no custom embedded parts as hosts or boards; Pi 40-pin, ESP32 and NodeMCU headers exist as data only.
- **Gotchas:** `solveCircuit` only sees breadboard contacts if the caller passes `contacts` (the seated-button test does). Fixtures are built with `node tools/avr/build-fixture.mjs <name>` and need `resources/arduino-data` in the worktree. **Side effect:** my first attempt linked the worktree's `resources/arduino-data` to the main checkout's; arduino-cli downloaded 5 builtin tools into the main checkout's `arduino-data/packages/builtin/tools` and touched its `tmp`. The link is removed; the worktree now has its own copy. Nothing tracked changed there. `assets-src/textures/breadboard_170_top.png` was already modified before my work and is not in my commits; the `vault/06 Design/assets/wave*/*.png` changes are not mine either.
- **For Andrei:** `npm ci`, lint, typecheck, `format:check`, `npm test`, the Blender build of `shield_*`, `button_6x6`, `button_12x12` (LFS models); nothing was seen in the running app.
- **Not done:** the mounting UI (stage 2); 3D visuals of the relay bank and motor shield (not mapped in `viewportVisuals.ts`); `SceneRig` presses only `keypad_4x4` keys, so the LCD keypad shield buttons cannot be clicked in 3D yet (the simulation supports them through `pressedKeypadKeys`); Pi HAT and ESP32 hosts; 9.12–9.17.
- **Next:** stage 2 UI (Mico approves the description first), then 9.12 onwards.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Logic gate ICs (9.7, 9.8, 74HC595)
- **Steps:** 9.7 (gate parts), 9.8 (gate behaviour) and the 74HC595 + inspector UI of 9.9, branch `phase-9/logic-ics` (from main e213e21), ADR-090, UI per [[Phase 9 UI v1]] section A only (B stacking and C camera not built). Boxes in [[Implementation Phases]] are **not ticked** (the Phase 9 steps are only on `origin/plan/phase9-expansion-boards`): **9.7 and 9.8 are done once Andrei passes them**; 9.9 is done for gates and the 595 (Arduino-driven LEDs, inspector), the rest of 9.9 is not touched.
- **Changed:**
  - Parts: new category `ics` in `packages/parts/src/ics/` (`ic_74hc00/02/04/08/14/32/86`, `ic_74hc595`), models from `tools/blender/cirku_parts/dip.py` (registered in `build_family.py`; all 8 `"ok": true`; sheet `06 Design/assets/ics-review-sheet.png`). `part.json` gets an optional `info` block (pinout, truth table, notes) that `get_part_datasheet` returns; `vcc_range` [2, 6] and `t_pd_ns`. Leg offsets in `KNOWN_THROUGH_HOLE_PINS` (rows e / f, 3.6 mm legs). Building guide has an "ICs on a breadboard" section.
  - Engine: `packages/sim-core/src/circuit/logicIc.ts` (`LogicIcEngine`, `checkLogicIcs`), `PinDriveInput.currentLimitA` (25 mA, clamps LED current), diagnostics `ic_no_power`, `ic_floating_input`, `ic_output_short` (blocking). `AvrPartRuntimeBridge` owns the engine (shiftOut edges solved at their own time, outputs pushed to board input pins, `getLogicIcStates()`, `kind: 'logic'` visuals).
  - UI: `components/inspector/LogicIcSection.vue` (pinout drawing, level dots, hover readout, gate table, "No power" note, 595 shift/latch strips), `services/logicIcView.ts`, `types/logicIc.ts`, same pin tooltip line in `ViewportContainer.vue`; `PartInspector.vue` shows it for logic chips.
- **Tests:** `sim-core/circuit/logicIc.test.ts` (truth tables of every gate, power, thresholds, Schmitt hysteresis, Problems, ring oscillator deterministic with 60 ns period, 595), `emulators/logicIcs.test.ts` (Uno running a prebuilt `shiftOut` sketch lights 8 LEDs in the right pattern; half adder 74HC86 + 74HC08 on a breadboard, all four combinations), breadboard snap / occupancy tests, `logicIcView.test.ts`, `LogicIcSection.test.ts`.
- **Gotchas:** the 595 test runs a **prebuilt** hex (`emulators/src/fixtures/shiftout-595-uno.hex`, compiled with arduino-cli from the `.ino` next to it), it does not compile in the test. GND is `passive`, not `gnd`, on purpose (a `gnd` pin drives 0 V and hides a missing ground). Library buttons (`button_6x6`) short pins 1 and 3 on a breadboard (their legs are 5.08 mm apart in Z), so the half adder test wires the buttons from outside. A ring faster than 256 solve passes per slice skips ahead (wrong frequency, deterministic).
- **For Andrei:** `npm ci`, lint, typecheck, `format:check`, `npm test`; nothing was seen in the running app (drawing, dots, tooltip untried in WebView2). Rust not touched.
- **Next:** Mico to try a half adder / 595 in the app; rest of 9.9; 74HC74 and 4000-series if wanted.
## 2026-12-21 — Claude (Opus 5.5) — Capacitors, diodes, transistors seat in breadboard holes
- **Steps:** added breadboard leg offsets to `KNOWN_THROUGH_HOLE_PINS` (`packages/parts/src/breadboard.ts`) for all capacitors, diodes, the zener, 2N2222/2N2907/TIP120/IRLZ44N, both RGB LEDs, both buzzers and the 7805. Values read from each model.glb's `pin_*` nodes (they match the existing resistor/LED entries). These parts now connect through holes and their legs occupy the holes (a wire onto a leg is refused).
- **Changed:** `breadboard.ts`, tests in `scene/breadboardSnap.test.ts` and `project-api/occupancy.test.ts`; skill `skills/cirku-circuit-builder/SKILL.md` section 3 rewritten with a leg-layout table and centring rule.
- **Next:** tag v0.1.1. Modules and boards (DHT, HC-SR04, ESP32, Nano, Pico...) also have downward legs in their GLBs but still don't seat; adding them would block wires onto their pins while on a breadboard, so it needs a template check first.
## 2026-12-21 — Claude (Opus 5.5) — Web viewer hosting, privacy note, PR
- **Steps:** 8.17 done (Pages build pulls LFS part models and builds `apps/share-page` into `/p/`; `release.yml` passes `vars.SUPABASE_URL` / `vars.SUPABASE_PUBLISHABLE_KEY` and `VITE_SHARE_BASE_URL`; `shareUrl` handles query-style bases, default `https://m1cko25.github.io/Cirku/p/?s=`). 8.14–8.16 ticked (Joshua). 8.18: unit tests + PRIVACY.md "Web viewer" paragraph done; a check on a real share link is still to do.
- **Mico:** add repository variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (publishable key only). Until then release builds have no cloud features and the Pages viewer shows "not set up yet".
- **Left:** real share-link check + screenshots; site is ~27 MB (models + thumbnails), first visit is heavy; zones, people, animated model parts and the network overlay are not drawn.
## 2026-12-21 — Claude (Sonnet 5.5), Orca worker "Joshua" — Web viewer UI (8.14–8.16)
- **Steps:** 8.14, 8.15, 8.16 of [[Web Viewer v1]] (ADR-088), branch `phase-8/web-viewer-ui` (from `phase-8/web-viewer` 07eb3e2). Boxes in [[Implementation Phases]] left unticked until Andrei has run it. 8.17 (hosting, app Share link) and 8.18 (Playwright, PRIVACY.md) not touched.
- **Changed:** `apps/share-page` is now Vue 3 + TresJS (`App.vue`, `TopBar.vue`, `SceneView.vue`, `InfoPanel.vue`, `AppLogo.vue`; `load.ts` preloads models with "n / m"; `catalog.ts`; `webgl.ts`). Pure, tested TS: `viewModel.ts` (document → parts, wires, code per board, wire colour names, asset refs), `highlight.ts` (small code colouring), `share.ts` (`fetchShare` calls `/functions/v1/share?slug=` with only the `apikey` header, no cookies; `slugFromLocation`, deep link, OS detection, download URL kept). `vite.config.ts`: Vue plugin, `assetsInclude` for .glb, `envDir: '../..'` (root .env locally; in CI `pages.yml` passes `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` as process env, which Vite prefers, so both work). One change in `@cirku/scene`: new tool mode `view` (left-drag orbits, a click selects, no box select), because no existing mode did both.
- **Choices where the spec was open:** Reset view returns to the camera saved in the shared project. Custom AI parts (no built-in model) use the scene's existing stand-in box; the label is a note at the bottom-left of the scene ("Shown as boxes: …") and the Part tab says "Custom part", because the scene can only attach badges to pins. Wire rows: hover highlights, a click pins the highlight (needed on touch). Code tab shows the board's main file plus other files in the same folder (file tabs when more than one). Bottom sheet has three heights (peek, half, full): drag or tap the handle. Selecting a part on a phone lifts the sheet from peek to half. No-WebGL: thumbnail + note, Part tab hidden, panel always shown. A missing/failed uploaded model is skipped (no error screen). The Datasheet link shows only when `part.json` has an http(s) `datasheet` (all are null today).
- **Left / for Andrei:** not run against a live share: only lint, vue-tsc (all workspaces), prettier, 17 share-page tests, 135 scene tests and `vite build --base /Cirku/p/` (1.4 MB main chunk + .glb files, all LFS models bundled). Check: the `share` function accepts a GET with only `apikey` (no `Authorization`) from github.io, the CORS answer, and the Pages artifact size with all models. The phone layout and the touch orbit/pinch are untested on a real phone. Not done: scene models' `setup` (moving parts, surfaces), zones, people and the network overlay are not drawn; the Part tab has no live values.
- **Mico, try:** `npm run dev -w @cirku/share-page` then open `http://127.0.0.1:4321/?s=<slug>` of a shared project (needs root `.env`): turn the scene, tap a part (outline + Part tab), Code tab (board picker, Copy code), Wiring tab (hover a row, the wire lights up), Low/High, Reset view. Narrow the window under 720 px for the phone layout. Open a bad slug for the error screen.
## 2026-12-21 — Claude (Opus 5.5) — Circuit-building skill for AI apps
- **Steps:** Mico's `cirku-circuit-builder` skill added at `skills/cirku-circuit-builder/SKILL.md`, checked against the code and corrected: rail hole numbers are not column numbers on `breadboard_830` (`column(n) = n + 2 + floor((n - 1) / 5)`, no rail beside columns 1, 2, 8, 14, ..., 62, 63); only the parts in `KNOWN_THROUGH_HOLE_PINS` make contact through holes (capacitors, diodes, transistors do not yet); wire ends are automatic (`connect_pins` has no end option).
- **Changed:** new read-only document command `get_building_guide` (`project-api/src/commands/guide.ts`, imports the SKILL.md with `?raw`), MCP `instructions` point to it, in-app assistant prompt mentions it, `tools.json` regenerated, `guide.test.ts`. README and Skills Index link the skill.
- **Next:** give capacitors, diodes and transistors breadboard leg offsets so they seat electrically (then update section 3 of the skill).
## 2026-12-21 — Claude (Opus 5.5) — ESP32 QEMU moved to Phase 12
- **Steps:** plan change only (ADR-087). Espressif QEMU has no Wi-Fi, GPIO, ADC or I2C emulation, so Mico moved it to Phase 12 (steps 12.8–12.9). Nothing built.
- **Next:** Mico to pick the next Phase 8 item from the remaining ideas.
## 2026-12-20 — Claude (Opus 5.5) — Custom chips and Pi full Linux moved to Phase 12
- **Steps:** plan change only. Mico moved the chip plugin slot and Pi level 2 full Linux out of Phase 8 into a new Phase 12 "Advanced emulation" (after the marketplace), ADR-086. Steps 12.1–12.4 (chips) and 12.5–12.7 (Pi) drafted from ADR-068, ADR-007 and [[Linux Board Simulation]]; scope unchanged.
- **Next:** Mico to pick the next Phase 8 item (suggested: ESP32 in Espressif QEMU); nothing started.
## 2026-12-20 — Claude (Opus 5.5) — Real boards over USB: backend, 8.12, 8.13, template fixes
- **Steps:** 8.8–8.13 done ([[Real Boards USB v1]], ADR-085). Backend `commands/hardware.rs` + Joshua's UI merged in PR 78; this branch adds 8.12 and 8.13. Also fixed: save prompt hidden behind New project (PR 79); templates blocked by "5 V wired into a 3.3 V pin" and shared 3V3/GND pins (PR 80: ERC caps a module's output at its supply; `TemplateBuilder.powerRails` breadboard rails; test that every template opens with no Problems).
- **Changed (8.12/8.13):** new read-only `read_real_serial` host command (project-api, `projectHost.ts`, tools.json): returns lines only while the user has a real port open in the Serial Monitor. `hw_list_ports` also lists `CIRKU_EXTRA_SERIAL_PORTS` (e2e only). New `e2e/specs/usb-serial.e2e.mjs` (Linux, socat pair: port listed, Source = real, board text shows, typed text reaches the board); CI installs socat.
- **Left:** not yet tried with a real Uno/ESP32 on Mico's PC. Bluetooth COM ports show in the port list. ESP8266 upload not in v1.
## 2026-12-20 — Claude (Sonnet 5.5), Orca worker "Joshua" — Real boards over USB UI (sections A–E)
- **Steps:** [[Real Boards USB v1]] UI side of 8.8–8.10 (plus the 8.11 core-download hook), ADR-085, branch `phase-8/real-boards-ui` (from `phase-8/real-boards` e8be085). Rust is NOT touched; the backend session writes `commands/hardware.rs`.
- **Changed:** new `services/hardware/` (`hardwareService.ts` = the `hw_*` commands and `cirku://hw-upload` / `cirku://hw-serial` events exactly as in section H; `hardwareFormat.ts` = real FQBN map, port/board mismatch, Serial.begin baud, plain error text; `hardwareSettings.ts` = per-PC localStorage `cirku.hardware.v1`), `stores/hardware.ts`, `components/hardware/` (`UploadToBoardButton`, `UploadConfirmDialog`, `HwUploadStrip`, `SerialSourceSelect`, `HardwareSettingsSection`), edits to `TopBar.vue`, `BottomPanel.vue`, `EditorShell.vue`, `SerialMonitorPanel.vue`, `SerialPlotterPanel.vue`, `SettingsDialog.vue`, `types/layout.ts` (new `hardware` settings section). Tests next to each. No MCP or assistant tools were added (user-only, section E).
- **Choices where the note was open:** the confirm dialog shows on every upload until "Don't ask again for this project" is ticked (the note says "first time per project"; this is the safer reading), and Settings → Ask before uploading turns it off everywhere. Last port per board is kept in localStorage by board part id, never in the `.cirku` file. Upload only lists boards that have a real build (Uno, Nano, Mega, Pro Mini, Pico, Pico W as `rpipicow`, ESP32 DevKit as `esp32:esp32:esp32`; ESP8266 and ESP-01 are not flashable in v1). Upload start opens the Code tab so the strip is seen. Switching Monitor to Plotter keeps the port open (400 ms grace before closing) so an Arduino is not reset by DTR. The monitor timestamps real lines as time since the source was picked. A port that disappears shows "COMx disconnected" and Cirku polls every 2 s to reopen it. For `core_missing` it sets `compilerStore.pendingCorePrompt` (the existing download dialog) and the strip offers Download then retries the upload. The port-mismatch note compares by board for AVR and by core for the rest.
- **Left / for Andrei:** not seen in the app, and the backend is not merged here, so nothing ran against real `hw_*` commands (tests use mocked invoke/listen). Run the full desktop suite and a Windows build once both branches meet. Not done: the AI's read-only access to a real board's serial output (8.12, needs the backend/read tool to see `hardware` store lines); the e2e with a virtual serial pair (8.13); the Plotter has no baud picker of its own (it follows the Monitor).
- **Mico, try (with the backend merged and an Uno plugged in):** select the Uno, press Upload to board (dropdown: pick board/port, Refresh, Help), confirm, watch the strip in the Code tab, Open Serial Monitor, switch Source to the Real port, change Baud, Reset board, unplug the cable (disconnect message) and replug. Settings → Hardware: ports list, Refresh, Ask before uploading, help for your OS.
## 2026-12-20 — Claude (Sonnet 5.5), Orca worker "Joshua" — Real network UI (sections A–D)
- **Steps:** [[Real Network UI v1]] A, B, C, D (8.1, 8.3, 8.5, 8.6 UI), ADR-084, branch `phase-8/real-network-ui` (from `phase-8/real-network` 28f037c). E (sliders/curves) and F (template) are NOT built: another session does their engine first.
- **Changed:** new `components/network/RealNetworkSection.vue` (switch, Where calls go, Secrets), `RealNetPromptDialog.vue` (mounted in `EditorShell.vue`), `stores/realNet.ts` (prompt queue, banner, chip count), `services/realNet/settings.ts` (host helpers, `clearForeignRealNetwork`), `StatusBar.vue` chip, `editor.openNetworkPanel()`, `projectFiles.ts` (shared open and template clear the switch and Always flags, set the banner), `PacketInspectorPanel.vue` + `packetFormat.ts` (REAL/MOCK badge, Real only, error reason, elapsed, Copy as cURL). Tests next to each. Also fixed a type error in `realNetHost.test.ts` (line 113).
- **Choices where the note was open:** hosts shown in the table = project rules plus hosts found in packet rows with `detail.real` (a detected host not in the project shows with the default route and is saved on first change). Kind is the detected one, else a port guess, else "Any". The secrets block is visible even with the switch off (names are needed before turning it on). Secret value inputs are write-only: the keychain has no read command, so a saved secret shows "•••••• saved" and the eye reveals only what was typed this session. The prompt answer applies to every host listed in the dialog; Stop answers Block. Banner is also shown for template projects (the note says so) and for shared read-only projects; the switch is disabled in a read-only share. Opening your own file, a cloud copy or a remix clears the banner. Error codes map: dns, timeout ("after N ms"), tls, refused, blocked, rate_limited, secret_missing, no_network, bad_url.
- **Left / for Andrei:** not seen in the app (WebView2). Run the full desktop suite, then try with a real local server. cURL is built from the selected row only: select the outgoing request row (the response row has no request body). Count in the chip is rows with `detail.real` (request and response are separate rows, so one call counts twice). Packet rows are capped at 5000, so the count and the detected hosts are too. Prompt: the Allow-once answer and Block are per run (engine). E and F still open.
- **Mico, try:** open Network panel, turn on Send to the real internet, + Add host `localhost:3000`, run a sketch that posts there (amber chip appears, click opens the panel), the prompt dialog on first call (Always saves it), Add secret then use `{{NAME}}` in a URL, Packets: Real only, click a real row, Copy as cURL. Open a template or shared project: switch is off and the banner shows.
## 2026-12-20 — Claude (Opus 5.5) — Phase 8 real-internet bridge: engine, Rust bridge, sensor curves, plant monitor
- **Steps:** 8.1–8.7 engine side (ADR-082, ADR-083), branch `phase-8/real-network`. UI per [[Real Network UI v1]] (approved by Mico 2026-12-20): sections A–D by Orca worker Joshua on `phase-8/real-network-ui`; E (sensor slider/curve box) built in commit 7765bf5; UI branch merged in.
- **Changed:** sim-core `network/realNet.ts` (routing, `RateLimiter`, URL parse), `NetworkModel.knowsHost` / `logExternal`, `world/sensorCurves.ts`; emulators `guest/realNet.ts` (`RealNetTransport`, `RealMqttClient`), `guestNet.ts` (real HTTP/MQTT paths), part bridge `environmentOverride`; project-format `realNetwork`, `sensorCurves`; project-api `set_real_network` (user-only, hidden from MCP/batch) and `set_sensor_curve`; desktop `sim/realNetBridge.ts`, worker `setRealNetHost` / `setSensorValue`, `services/realNet/` (gate + host + session), store wiring; Rust `commands/realnet.rs` (ureq HTTP, rumqttc MQTT, keychain secrets `realnet.<projectId>.<NAME>`); ESP32 HAL `Arduino.h` (interrupts stubs for DHT); template `plantMonitor.ts` + fixture + `examples/plant-monitor/`.
- **Verified here (Linux cloud):** `cargo test --lib realnet` 9/9 (localhost HTTP, a tiny local MQTT broker, secrets), vue-tsc, eslint, the new unit tests and `plantMonitor.realnet.test.ts` (real firmware ↔ sample server on 127.0.0.1; DHT22 reads; Water now turns the pump on).
- **Not verified:** nothing seen in the running app; no real public host or broker reached (sandbox); Windows build (Andrei).
- **Left:** per-template lesson text for the plant monitor (the lesson panel is smart-room only); raw sockets to real hosts; "non-deterministic" mark in test reports for real runs; Pico W has no Wi-Fi emulation.
- **Mico, try (after the UI lands):** run `node examples/plant-monitor/plant-server.mjs`, New project → Plant monitor (real API), Network panel → switch on, Run, Always for `localhost:3000`, open http://localhost:3000, press Water now.

## 2026-12-20 — Claude (Opus 5.5) — Wire hop-overs, stacking, corner choice, bend handles
- **Steps:** Mico's wire overlap request, ADR-081, branch `feat/wire-hop-overs`.
- **Changed:** new `packages/scene/src/wireLayout.ts` (+ test), `wireGeometry.ts` (batch uses the layout, `WIRE_RADIUS_M` now lives in wireLayout), `SceneRig.vue` (bend handles, drag, double-click, right-click), `schema.ts` + `update_wire` (`bendCorner`), `WireInspector.vue` (Corner row + hint), `breadboard2dLayout.ts` (`buildWireSvgPathsWithHops`), `Breadboard2DView.vue`, editor store (`selectedWireBendIndex`), `useEditorShortcuts.ts` (Delete removes a picked bend), `ViewportContainer.vue`, MCP `tools.json`.
- **Left:** not tried in the Tauri app yet (geometry checked in a headless three.js render).
- **Mico, try:** two Straight wires along the same row (second sits on top), a wire across them (hops over), a Bent wire with Corner Auto/Across/Along, select it and drag its handles, double-click to add a bend, Delete to remove it, Ctrl+Z.

## 2026-12-20 — Claude (Opus 5.5) — Female header sockets (Uno, Mega)
- **Steps:** finishes 7.12, ADR-080, branch `feat/header-sockets`.
- **Changed:** new `packages/parts/src/socketHeaders.ts` (socket tables from the board GLBs), `breadboard.ts` (socket hosts in snapping, explain chip and contacts), `wiringFeel.ts` (glow on sockets), `SceneRig.vue` (boards count as snap hosts), `wireGeometry.ts` (`isSocketPin`), `occupancy.ts` (socket messages). Tests: `scene/headerSockets.test.ts`, occupancy and netSolver additions.
- **Left:** not seen in the app. LCD backpack has no female header to snap into (see ADR-080).
- **Mico, try:** place an Uno, drag an LED over D13 and the GND next to it (green chip "Plugs into header sockets D13, GND_3"), drop it, run Blink: the LED lights. Try to wire D13 while the LED is in it (refused).

## 2026-12-20 — Claude (Opus 5.5) — Updater feed + update prompt for the v0.1.0 test release
- **Steps:** 7.6 follow-up, ADR-079, PR 70 (`ci/updater-feed`) and PR 71 (`feat/update-prompt`).
- **Changed:** `release.yml` job `updater-feed`, `apps/desktop/scripts/updater-feed.mjs`, `src-tauri/src/commands/updates.rs` (+ `mod.rs`, `lib.rs`).
- **Left:** after both merge, tag `v0.1.0`, check the draft has installers + `latest.json`, Mico publishes it. Real updater test = ship v0.1.1 and relaunch v0.1.0.
- **Gotchas:** `cargo check` locally needs placeholder `binaries/arduino-cli-<triple>` and the resource folders. Draft or pre-release = no feed for the app.
- **Verify:** `cargo clippy --features updater` passes; CI green on both PRs.
## 2026-12-20 — Claude (Opus 5.5) — App e2e green on Windows and Linux
- **Steps:** 7.4 follow-up, branch `fix/e2e` (PR 69).
- **Changed:** `e2e/wdio.conf.mjs` (classic WebDriver, `CIRKU_E2E=1`, page dump on failure), spec (skip first-run card, "Uno R3 compatible", waits for enabled), `data-testid="viewport-3d"`, `aria-label="Compile"`, splash skipped under e2e, `ci.yml` (LFS model for `check`, verbose msedgedriver + diagnostics on Windows failure).
- **Gotchas:** WebView2 ignores `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` when the app passes its own browser args (wry always does), so msedgedriver's `--remote-debugging-port` never arrived ("DevToolsActivePort file doesn't exist"). `commands/splash.rs::apply_env_browser_args` copies the variable into every window's args. Also: CI checks out without Git LFS.
- **Verify:** CI `App e2e` both OSes: 6 passing.
## 2026-12-20 — Claude (Opus 5.5) — Sentry crash reports + GitHub Pages deploy
- **Steps:** follow-ups to 7.5 and 7.7, ADR-078, branch `feat/sentry-and-pages`.
- **Changed:** `services/telemetry/sentry.ts` (+ test), `telemetry.ts` (Sentry backend when `VITE_SENTRY_DSN` is set), `types/privacy.ts`, `stores/privacy.ts`, CSP in `tauri.conf.json`, `release.yml` (`SENTRY_DSN` secret), `.env.example`, `PRIVACY.md` (names Sentry), `.github/workflows/pages.yml`, `apps/site` (base `./`, README).
- **Left:** Mico adds the `SENTRY_DSN` secret and sets Settings → Pages → Source to GitHub Actions. Optional later: upload source maps to Sentry in `release.yml`.
- **Verify:** telemetry tests pass (`npx vitest run apps/desktop/src/services/telemetry`); turn on Crash reports in a build with the DSN, throw an error in devtools, see it in Sentry. Pages: run the Pages workflow, open https://m1cko25.github.io/Cirku/.

## 2026-12-19 — Claude (Opus 5.5) — Real-internet IoT bridge added to Phase 8 (plan only)
- **Steps:** none done; new steps 8.1–8.7 + exit gate at the start of Phase 8 (Mico: "yup, put it in phase 8"). ADR-077. Branch `plan/real-internet-bridge`.
- **Changed:** [[Implementation Phases]] (Phase 8 section, phase table; "bridge to real MQTT brokers" folded into 8.2), [[Decisions]] ADR-077, [[Project State]] note. No code.
- **Left:** UI for 8.1/8.4/8.5/8.6 must be described for Mico's approval before building (ADR-015).

## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 7 chunk E (install, e2e, release, site)
- **Steps:** 7.8, 7.4, 7.6, 7.7 (all partly), ADR-076, branch `phase-7/release-install`.
- **Changed:** `bundle_archive.rs` + `compile.rs` (zip unpack), `prefetch-toolchains.mjs` (packs the zip), `tauri.conf.json`, `tauri.release.conf.json`, `windows/hooks.nsh`, Cargo `updater` feature, `ci.yml` (AppImage, sizes, e2e job), `release.yml`, `e2e/`, `apps/site/`, [[Release Setup]].
- **Left / for Andrei:** Rust not compiled or tested here; run `cargo test` for `bundle_archive`, a Windows `npm run build` (check the first-launch unpack and compile), and the CI run (e2e selectors are from source and untested; installer sizes appear in the run summary). Cargo.lock needs the updater crate added by the first build.
- **Mico, try:** install a build, first launch shows "Setting up the Arduino compiler… %", compile Blink offline. Then follow [[Release Setup]] for keys and accounts.

## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Solderless jumpers (Straight / Bent)
- **Steps:** [[Jumper Wires v1]] section "Straight and bent wires" (approved by Mico 2026-12-19). Branch `feat/solderless-wires`, ADR-073.
- **Changed:** `wireGeometry.ts` (`buildSolderlessPath`, legs in `createWireBatch`), `WireInspector.vue` (Ends hidden unless Curved), `Breadboard2DView.vue` (silver tip), tests in `wireGeometry.test.ts` and new `WireInspector.test.ts`.
- **Left / for Andrei:** full suite and builds not run. **Not seen in the app.**
- **Mico, try:** set a wire to Straight, then Bent with a bend point (flat cable, silver legs into the holes); Uno header to breadboard (longer leg at the lower end); select it (orange outline); Curved shows Male/Female again; 2D view silver tips; Low graphics.

## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Jumper Wires v1
- **Steps:** [[Jumper Wires v1]] (approved by Mico) built. Branch `feat/jumper-wires`, ADR-072.
- **Changed:** `packages/scene/src/wireGeometry.ts` (`createWireBatch`, `computeJumperEnd`, `buildJumperPath`, `defaultWireEndType`, `resolveWireHit`), `SceneRig.vue` (one wire batch, rebuilt on graphics change), `camera.ts`; `project-format` `endA`/`endB` on wires; `update_wire` + regenerated `mcp-link/tools.json`; `WireInspector.vue` Ends toggles; `Breadboard2DView.vue` + `wireEndMarkers2D`; `wireService.ts` 10-colour cycle. Tests: wireGeometry, project round-trip, wireService. Lint, typecheck, prettier and those tests pass. sim-core untouched.
- **Left / for Andrei:** full suite, `cargo check` not run. **Not seen in the app.**
- **Mico, try:** Uno pin to breadboard hole (thin cable, black housings, cable leaves straight); a module pin (female socket end); wire inspector, Ends, flip End A / B; select a wire (orange outline, no thick tube); 8+ wires (colours cycle, 5V red, GND black); 2D Breadboard view (dark end rectangles); Low graphics. Known gaps: no seating check against real part geometry; the Uno's 2-pin side header and other parts with female headers need a manual override.

---
# Handoff Log

Newest entry on top. One entry per agent session. Template: [[Handoff Template]].

---
## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 7 chunk C (7.12 finish, 7.3 partly, chunk A leftovers)
- **Steps:** 7.12 (slide-in, hole glow, sink check), 7.3 partly (CPU budget chip), splash progress feed, Part Builder undo for the pins table. Branch `phase-7/wiring-perf`, ADR-074.
- **Changed:** `SceneRig.vue` + `wiringFeel.ts` (seat slide, glow), `StatusBar.vue` + `services/cpuBudget.ts` + `types/cpuBudget.ts`, `main.ts` + `startup.ts` + `splash.rs` + `compile.rs` (splash feed), `stores/partBuilder.ts` (undo snapshot includes pins).
- **Left / for Andrei:** full suite, builds, `cargo check`. Not seen in the app. Not done: female-header snapping (no such part), instancing, new LODs, AVR idle skipping, "Opening last project…" (no such behaviour).
- **Mico, try:** drag an LED or chip over a breadboard (green/amber discs on the holes, part hovers then slides in on release; Alt = off); place one from the parts panel; Run with 2+ boards and speed 4× (status bar chip, amber with tips on hover); first launch after clearing `%LOCALAPPDATA%\Cirku\ad` (splash bar shows "Preparing the Arduino compiler"); Part Builder: edit a pin label, Ctrl+Z.

---
## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 7 chunk D (templates, onboarding, reporting)
- **Steps:** 7.1 done; 7.2 and 7.5 partly. Branch `phase-7/templates-onboarding`, ADR-075, [[Phase 7 UI v1]] section F.
- **Changed:** `services/templates/` (3 templates + firmware strings), `sim/templates.test.ts`, `tools/templates/build-fixtures.mjs` + prebuilt fixtures, `NewProjectDialog`, `HelpMenu`, `FeedbackDialog`, `components/onboarding/` (tour, lesson, privacy switches), `stores/privacy.ts`, `stores/onboarding.ts`, `services/telemetry/`, `services/feedback.ts`, Settings → Privacy, `data-tour` hooks, Ctrl+N and File → New project open the dialog.
- **Left / for Andrei:** full suite and builds not run. **Not seen in the app.** Not done: tour step for toolchain setup, lesson steps do not self-tick, Rust crash reports, a Sentry SDK.
- **Mico must do (7.5):** choose a crash/analytics service (or your own endpoint) and set `VITE_CRASH_ENDPOINT` / `VITE_ANALYTICS_ENDPOINT` in the release build env; optionally a feedback email (`FEEDBACK_EMAIL`). Empty = nothing is ever sent.
- **Mico, try:** clear `localStorage` (or first launch): privacy card, then 5 tips; Skip; Help → Restart the tour; File → New project → each template card, Run (smart room lamp clicks when the visitor walks by; greenhouse pump on dry soil; parking relay when the car comes close); Help → lesson panel; Help → Send feedback; Settings → Privacy.

---
## 2026-12-19 — Claude (Opus 5.5), thread Claude — first half of Phase 7, paused
- **Steps:** 7.9, 7.10, 7.11, 7.13 done; 7.12 partly. Chunk A merged (PR 52); chunk B is PR 53 (`phase-7/wiring-scripts`).
- **Changed:** merged main into `phase-7/wiring-scripts` (conflicts only in the vault: both chunks' ticks, ADR-070 kept once (main had it twice), ADR-071, both Project State and Handoff entries); regenerated `mcp-link/tools.json` for the new `script` field of `create_custom_part`.
- **Checked:** after the merge, lint, typecheck, prettier, vitest 833 passed / 1 expected fail / 6 skipped, mcp-link cargo tests 7 pass; GitHub CI green on db78b32. Andrei saw two exit-gate tests time out once under load (flaky).
- **Left:** see Project State "Next step": Mico tries both chunks in the app; finish 7.12; second half of Phase 7.

---
## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 7 chunk B (7.9 scripts live, 7.12 wiring polish)
- **Steps:** 7.9 done, 7.12 partly. Branch `phase-7/wiring-scripts`, ADR-071. [[Phase 7 UI v1]] set to approved.
- **Changed:** `apps/desktop/src/sim/scriptHost.ts` (+ test) runs custom-part scripts live; `custom/script.ts` in `@cirku/parts`; `behaviourSandbox.ts` (seeded random, simulated clock, line numbers, pin summary); Part Builder Script section; `create_custom_part` `script` + `testBehaviourScript` on `ProjectHost`; assistant card note; `wiringFeel.ts`, `explainBreadboardSnap`, Alt, snap chip, `solveProjectNets` cache.
- **Checked:** lint, typecheck, `scriptHost`, `behaviourSandbox`, `wiringFeel`, `breadboardSnap`, `wireService`, `customParts` (project-api), parts, stores, scene/assistant component tests.
- **Left / for Andrei:** full suite + `cargo check` not run. For Mico, try in the app: Part Builder → Behaviour → Script → Test; run a project with that part and break the script (throw) to see the red "Script stopped" badge; drag a LED onto a breadboard (green chip, rotate it 90° for the amber short chip); hold Alt while dragging. Not done: 120 ms slide-in animation, female-header snapping, glow on the target hole; the per-move solve in a wire drag was not found (only duplicate solves per edit removed).

---
## 2026-12-19 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 7 chunk A (7.10, 7.11, 7.13)
- **Steps:** 7.10 splash, 7.11 logo loader, 7.13 Part Builder scroll/drag fields, as in [[Phase 7 UI v1]] A, B, D (now approved). ADR-070. Branch `phase-7/splash-loading-fields`.
- **Changed:** Rust `commands/splash.rs` + `lib.rs` + `tauri.conf.json` (main window hidden); `public/splash.html|js`; `services/startup.ts`, `main.ts`; `components/brand/CirkuLoader.vue` and `ProjectLoadingOverlay.vue` replacing spinners; `services/numberScrub.ts`, `composables/useNumberScrub.ts`, undo in `stores/partBuilder.ts`, outline in `PartBuilderViewport.vue`. Tests: numberScrub, useNumberScrub, partBuilderUndo, startup, CirkuLoader. Lint, typecheck and these tests pass.
- **Not done / for Andrei:** `cargo check` (Rust unverified), full suite. **Not seen in the app.** Splash progress bar is not fed yet; "Opening last project…" not reported; transparent rounded splash is Windows/Linux only (macOS is a rectangle).
- **Mico, try:** (1) start the app: splash appears at once, logo animates, main window shows after ≥0.8 s, no blank window; (2) Compile/Run shows the small logo; open a project shows the 64 px logo with a step; (3) Part Builder: scroll over X mm of a feature (0.1; Ctrl 1; Shift 0.01), drag a label sideways, preview moves and the feature gets a blue box; Ctrl+Z undoes the whole scroll/drag at once.

---
## 2026-12-19 — Claude (Opus 5.5), thread Claude — crash reports and analytics consent
- **Steps:** plan only, no code. Branch `plan/telemetry-consent`, ADR-069.
- **Changed:** step 7.5 in [[Implementation Phases]] and section F of [[Phase 7 UI v1]]: crash reports and usage stats are asked on first launch (both off), not on by default.

---
## 2026-12-18 — Claude (Opus 5.5), thread Claude — Phase 7 UI description
- **Steps:** design only (ADR-015), no code. Branch `design/phase-7-ui`.
- **Changed:** [[Phase 7 UI v1]] for 7.9–7.13 and short notes for 7.1, 7.2, 7.3, 7.5; linked from [[00 Home]].
- **Left:** Mico to approve or change it, and to choose crash reports/analytics opt-out (plan) or asked on first launch.

---
## 2026-12-18 — Claude (Opus 5.5), thread Claude — Phase 7 additions and custom chips plan
- **Steps:** plan only, no code. Branch `plan/phase-7-8-additions`, ADR-068.
- **Changed:** [[Implementation Phases]] Phase 7 steps 7.9–7.13 (behaviour scripts live + AI tools, splash screen, animated-logo loading, wiring polish, Part Builder XYZ scroll/drag) and a Phase 8 "custom chips" item; committed Ken's [[Custom Chip Support]] research and linked it from [[00 Home]].
- **Left:** UI steps need a written description approved by Mico before code. Chip plugin effort and speed are Ken's estimates.

---
## 2026-12-18 — Claude (Opus 5.5) via Orca bot Ken — custom chip support research
- **Steps:** none from the phase plan (research only, no code).
- **Changed:** Ken wrote [[Custom Chip Support]] (Mico asked whether users can add chips Cirku cannot emulate). Linked from [[00 Home]].
- **Verdict:** possible with a "chip backend plugin" interface (WASM worker or sidecar), Renode (MIT) first, QEMU forks (GPL-2.0, out of process only) second; Wi-Fi/BLE and exotic peripherals stay limited. Effort estimate ~5–7 person-weeks for v1.
- **Left:** planned in Phase 8 (ADR-068). Effort and speed figures are Ken's estimates, not checked.
- **Verify:** open [[Custom Chip Support]]; sources at the bottom.

---
## 2026-12-18 — Copilot — CI format-check fix (PR #48)
- **Steps:** Fix failing GitHub Actions job "Lint, typecheck, test" (run `50228997928`, job `154914263801`).
- **Changed:** Prettier-only formatting in `packages/scene/src/partVisuals.ts` and `packages/sim-core/src/circuit/netSolver.ts`; updated `Project State.md`.
- **Left:** Actions should rerun on the pushed commit. No behavior changes.
- **Gotchas:** CI passed lint; the job failed only at `prettier --check .`, which reported those two files.
- **Verify:** `npm run format:check`, `npm run lint`, `npm run typecheck`, and targeted Vitest for `netSolver.test.ts`, `partVisuals.test.ts`, and `sensors.test.ts` (30 tests), all pass.

---
## 2026-12-18 — Antigravity (Gemini 4 Neon) — input parts functionality (toggle switch & other inputs)
- **Steps:** Fix toggle switch and all remaining input parts (`switch_toggle`, `switch_slide`, `dip_switch_4`, `keypad_4x4`, `touch_ttp223`, `ir_remote_21` + `ir_receiver_vs1838b`) end-to-end across circuit solver, runtime, 3D scene, 2D breadboard, and Inspector.
- **Changed:**
  - `packages/sim-core/src/circuit/netSolver.ts` (+`netSolver.test.ts`): added `switchPositions` (SPDT COM↔A / COM↔B), `dipStates` (4 independent switch pairs), `pressedKeypadKeys` (row↔column matrix union), and `touchedParts` (powered TTP223 `IO` drive respecting `active: high|low` and `vcc_range`).
  - `packages/parts/src/breadboard.ts`: added `KNOWN_THROUGH_HOLE_PINS` for `pot_trimmer_10k`, `switch_slide`, `switch_toggle`, `dip_switch_4`, `touch_ttp223`.
  - `packages/parts/src/sdk/behaviour.ts`, `packages/parts/src/behaviours/irReceiver.ts`, `packages/parts/src/behaviours/index.ts` (+`sensors.test.ts`): added `irSignal` input and `irReceiverBehaviour` (`ir_receiver_vs1838b`) emitting 68-edge NEC pulse trains.
  - `packages/emulators/src/avr/partBridge.ts`, `apps/desktop/src/sim/{simTypes,simSessionCore,simWorkerApi,simEngine}.ts`, `apps/desktop/src/stores/simulation.ts`: plumbed switch, DIP, keypad, touch, and IR states/actions through the worker bridge and store.
  - `packages/scene/src/{camera,partVisuals,index}.ts` (+`partVisuals.test.ts`), `packages/scene/src/{SceneRig,CirkuViewport}.vue`, `apps/desktop/src/components/scene/ViewportContainer.vue`: added 3D animations (`ctrl_lever`, `ctrl_sw1..4`, `ctrl_key_*`, `light_out`) and direct 3D click/hold raycasting.
  - `apps/desktop/src/components/inspector/PartInspector.vue`, `apps/desktop/src/components/scene/Breadboard2DView.vue`, `apps/desktop/src/services/partPlacement.ts`: added Inspector Live Controls (including Switch Position before/during Run), 2D Breadboard symbols/clicks, and part display names.
- **Checked:** `npm run typecheck` (all 10 workspaces), `npm run lint` (`eslint .`), and vitest for `netSolver.test.ts` (14), `sensors.test.ts` (8), `partVisuals.test.ts` (8), and `simSessionCore.test.ts` (6).
- **Not done / untested:** Not yet visually verified in the running Tauri desktop app; full workspace test suite not run.
- **Verify in the app:** (1) Wire a battery/5V → `switch_toggle` (or `switch_slide`) COM → LED A on pin A, LED B on pin B; Run and click the switch in 3D, 2D, or Inspector: the lever flips and alternates which LED lights. (2) `dip_switch_4`: click individual rockers SW1–SW4 in 3D, 2D, or Inspector to close/open pairs `[1,8]..[4,5]`. (3) `touch_ttp223`: power VCC/GND, wire IO → resistor → LED; test both `momentary` and `toggle` modes and `active: high/low`; `light_out` glows when active and powered. (4) `keypad_4x4`: press keys in 3D or Inspector to bridge `R1..R4` ↔ `C1..C4`. (5) `ir_remote_21` + `ir_receiver_vs1838b`: press keys on the remote in 3D or Inspector to transmit NEC frames on `OUT`.

---
## 2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua" — output parts audit
- **Steps:** Mico's audit of every output part (simulation and 3D, on the app path). Branch `fix/output-parts-audit`. ADR-067. Report: [[Output Parts Audit 2026-12-18]].
- **Changed:** `emulators/src/avr/partBridge.ts` (PWM, user inputs, aliases, dynamic contacts), new `nullEmulator.ts`; `apps/desktop/src/sim/simSessionCore.ts` (bridge contacts in the LED solve, boardless bridge, re-solve on input), new `services/viewportVisuals.ts` (used by `ViewportContainer.vue`); `packages/parts`: `behaviours/l298n.ts`, `rgbLed.ts`, SDK visual states `rgb`/`driver`; `packages/scene`: `partVisuals.ts` (screen flip, shaft marker, pump shake, sound rings, RGB), `SceneRig.vue`, `camera.ts`; `esp32-hal` (`build.mjs`, `Arduino.h`, `Wire.h`, new `pgmspace.h`, `SPI.h`) and the Rust mirror in `esp32_hal.rs`/`compile.rs`; `Adafruit_NeoPixel` 1.12.5 vendored; `tools/avr/build-fixture.mjs`; `audit-*` fixtures in `emulators/src/fixtures`; `simSessionCore.test.ts` golden digests re-baselined (only `pinReadings`).
- **Checked:** eslint, vue-tsc/tsc (all workspaces), prettier on new files, vitest for `packages/parts`, `packages/scene`, `emulators` (`avr`, `phase3ExitGate`), `apps/desktop` `src/sim` and `viewportVisuals`. Not run: full suite, builds, the app, any Rust.
- **Not done / untested:** NeoPixel on Pico (rp2040js has no PIO; test is `it.fails`) and on ESP32/ESP8266 (needs a WS2812 shim); PWM on ESP32, RP2040 and Pi `PWMLED`; ESP32 Servo/LiquidCrystal; Mega; session-level sketch tests for buzzer, servo, LCD, seg7, TM1637; the Rust changes were not compiled; the 3D look (orientation, shaft marker, rings, pump shake) was not seen.
- **Dev setup:** plain copies of `binaries` and `resources/arduino-data` (git-ignored). Fixtures are rebuilt with `node tools/avr/build-fixture.mjs <name>` (Uno) or `node packages/esp32-hal/build.mjs <sketch> -o <out.wasm> [--esp8266]` with Zig.
- **For Andrei:** `npm ci`, lint, typecheck, `format:check`, `npm test`, `cargo check` and `cargo test --lib esp32_hal` (new library collection; watch `hal_build_hash` and `zig_compile_args` call sites), `phase3ExitGate` (11 libraries now).
- **Verify in the app (Mico):** (1) Uno + NPN + LED (base through 1 kohm from a pin): the LED lights; same with a relay and with an ESP8266. (2) `rgb_led_cc` on three PWM pins with resistors, `analogWrite` 255/128/0: orange mix. (3) Gear motor on an L298N (VS 9 V, GND shared, ENA on a PWM pin, IN1 high, IN2 low): the wheel spins, slower at half PWM, reverses when IN1/IN2 swap. (4) Battery + fan or gear motor with no board: it spins, and reverses when the battery is flipped. (5) `motor_130`: the orange paddle spins; pump shakes. (6) Passive buzzer with `tone()`: rings pulse and you hear it. (7) `neopixel_ring_16` on an Uno with Adafruit_NeoPixel: all 16 pixels show (not on Pico or ESP yet). (8) OLED with Adafruit_SSD1306 on Uno and on ESP32: text reads upright and not mirrored; if it is flipped tell me, it comes from the GLB UVs.

---
## 2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua" — output parts get behaviour
- **Steps:** bug fix from Mico: 7-segment (1 digit), TM1637, LCD 16x2 (parallel and I2C), solenoid lock and 5 V fan did nothing. Branch `fix/output-parts`. ADR-066.
- **Changed:** `packages/parts/src/behaviours/{seg7,tm1637,hd44780,lcd1602,solenoid,dcMotor,transistor,electrical}.ts` (+`displaysAndMotors.test.ts`), registered in `behaviours/index.ts`; `sdk/behaviour.ts` (new visual states, `PinElectricalState.resistive`); `sim-core` `getPinResistiveDrive` (+test); `emulators/src/avr/partBridge.ts` (resistive pin state, TM1637 mid-slice ACK); `part.json` of fan, motor_130, tt_motor, pump_mini, solenoid (`negative` is passive) and seg7_1digit (`COM` passive); scene: `partVisuals.ts` (+test), `SceneRig.vue`, `camera.ts`; `ViewportContainer.vue`; libraries `TM1637` and `LiquidCrystal_I2C` in `resources/arduino-libraries` (+ manifest and licence list); 7 sketches in `emulators/src/fixtures`; 7 new real-sketch tests in `phase3ExitGate.test.ts` (count 8 to 10 libraries).
- **Checked:** eslint, prettier on the touched files, vue-tsc/tsc (all workspaces), vitest for `packages/parts`, `packages/scene`, `sim-core/src/circuit`, `emulators` (`phase3ExitGate`, `partBridge`, `avr`) and `project-api`. The exit-gate tests compile the sketches offline with the bundled arduino-cli: LCD "Hello, Cirku" in 4-bit, 8-bit and I2C; TM1637 shows 1234 with the colon; the 7-segment counts 0..9; the fan spins through an NPN, a MOSFET and straight from 5 V; the solenoid retracts when a relay switches 12 V from a bench supply. Not run: full suite, builds (Andrei), `apps/desktop` tests, the app.
- **Not done / untested:** the 3D look (glowing segments, LCD texture orientation, latch slide, spin) was never seen in the app. No behaviour without a board (battery + fan). PWM through a transistor is full speed. `LiquidCrystal_I2C` is our own LGPL version, not the popular copy (no licence upstream).
- **Dev setup:** plain copies of `apps/desktop/src-tauri/binaries` and `resources/arduino-data` (git-ignored) from the main checkout so the offline compile tests run.
- **For Andrei:** `npm ci`, lint, typecheck, `format:check`, `npm test` (watch `partBridge`, `phase3ExitGate`, `propertyMeta`, part catalog tests, desktop tests that read `part.json`).
- **Verify in the app (Mico):** (1) Uno + LCD 16x2 wired RS D12, E D11, D4-D7 to D5, D4, D3, D2, VDD 5V, VSS GND, RW GND, A 5V through 220 ohm, K GND, with the "Hello World" LiquidCrystal example: the text appears on the glass. (2) `lcd_1602_i2c` on A4/A5 with LiquidCrystal_I2C (`lcd.init(); lcd.backlight();`). (3) TM1637 on any two pins with `TM1637Display`: digits and colon. (4) 7-segment: COM to GND, each segment through 330 ohm. (5) Fan: + to 5V, - to GND, then + to 5V and - to the collector of an NPN switched by a pin through 1 kohm. (6) Solenoid: relay COM to +, NO to a bench supply set to 12 V, relay IN from a pin: the latch slides back when the relay clicks.

---
## 2026-12-18 — Claude (Sonnet 5.5), Orca worker "Joshua" — Viewport Tools v1
- **Steps:** built [[Viewport Tools v1]] (approved by Mico 2026-12-18, status updated). Branch `feat/viewport-tools`. ADR-063, ADR-064, ADR-065.
- **Changed:** `packages/scene`: `selectionMath.ts` (+test), `SceneRig.vue` (Hand tool, left-button mapping, box select, group pivot gizmo, group surface slide, active/selected outlines), `CirkuViewport.vue`, `camera.ts`, `index.ts`. Desktop: `stores/editor.ts` (selection set, clipboard), `services/{selectionActions,selectionCommands,selectionLayout,shortcutGating}.ts` (+tests), `composables/useEditorShortcuts.ts`, `components/scene/{ViewportToolbar,ViewportHintBar,viewportHints,ViewportContainer,ScenePanel,Breadboard2DView}`, `components/inspector/{MultiSelectInspector,InspectorPanel}.vue`, `components/layout/{LeftRail,EditorShell}.vue` (+`LeftRail.test.ts`), `stores/assistant.ts`.
- **Checked:** eslint, prettier, vue-tsc (all workspaces), vitest for the touched files only (selectionMath, editor store, selectionLayout, selectionCommands, shortcutGating, LeftRail, PartInspector, assistant store). Not run: full suite, builds, the app.
- **Not done / untested:** nothing was tried in the running app: the box, the pivot gizmo (rotate about X/Z tilts parts like the single gizmo), the group slide, the camera buttons (Alt+left orbit, middle orbit) and the rail widths are unverified visually. No test drives the 3D pointer code (WebGL); the pure parts are tested. No drag box in the 2D Breadboard view. Align/distribute use origins, not model bounds.
- **For Andrei:** `npm ci`, lint, typecheck, `format:check`, `npm test` (watch `PartInspector.test.ts`, `editor.test.ts`, `assistant.test.ts`, anything that sets `selectedPartId`).
- **Verify in the app (Mico):** left rail shows AI with no overlap. Select tool: drag a box over empty space (orange box, parts inside get outlines, the first picked is brighter when several); Shift adds, Ctrl removes, Ctrl+A all, Esc clears. Middle-drag and Alt+left-drag orbit, right-drag pans, wheel zooms; Hand (H) left-drag pans. Select 3 parts, press G and drag the gizmo, then R and rotate: they move together and one Ctrl+Z puts all back. Inspector: "3 parts selected", click a name to select only it, Align, Distribute, group X/Y/Z. Ctrl+D, Ctrl+C then Ctrl+V and Delete on two wired parts (the wire between them is copied). Press Run: box select still works, Move/Rotate/Wire are greyed. Typing in a field or in the code editor must not switch tools.

---
## 2026-12-17 — Claude (Opus 5.5), thread Claude — Phase 6 run and close
- **Steps:** coordinated 6.0–6.8 (Joshua codes, Andrei tests, Claude reviews and checks in the app); 5.12 ESP8266 review. PRs #34–#41 merged by Mico. ADR-055 (AI is bring-your-own-key, no ai-proxy).
- **Changed (by Claude):** `commands/esp32_hal.rs` (`-DCIRKU_ESP8266=1` after the `-I` include dir); `commands/mcp.rs` (Claude Desktop config candidates incl. the Store/MSIX package folder) and `ConnectAiDialog.vue` (wrapping, min-w-0 children, reveal error shown); vault: [[AI Assistant and MCP v1]] approved, [[Viewport Tools v1]] draft, Phase 6 closed in [[Implementation Phases]].
- **Checked:** Andrei's full runs on every Phase 6 branch (last: 650 tests, cargo tests, vite build); dialog fix checked in the running dev app (text wraps, Explorer opens Claude's folder).
- **Left:** Mico approves [[Viewport Tools v1]] tomorrow. Open gaps: Uno still ~0.3 s wall per sim second (WASM core later, ADR-057); MCP tools list not filtered by access mode; no `listChanged` push; AI-made parts can't carry behaviour code; chats not saved with the project; Pico W Wi-Fi not simulated.
- **Gotchas:** fresh Orca worktrees lack `binaries/arduino-cli…exe` and `resources/arduino-data`: copy them as plain files (junctions break arduino-cli). Mico's Claude Desktop is the Store build, so its config is not in `%APPDATA%\Claude`.
- **Verify:** `npm test`; Settings → AI → Connect your own AI app → Claude Desktop → Open file location.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 6.8 AI-made custom parts
- **Steps:** 6.8 and section C of [[AI Assistant and MCP v1]]. Branch `phase-6/ai-parts` (on top of `phase-6/mcp`). ADR-061, ADR-062.
- **Changed:** `packages/parts/src/spec/preview.ts` (headless rasteriser + PNG); `packages/project-api`: `customParts.ts` (draft, validate, preview, package), `commands/customParts.ts` (six commands), `customPartsMemory.ts` (test host), `host.ts` (5 new host methods), registry/index, `stubHost`, tsconfig `vite/client`; desktop: `stores/customPartDrafts.ts`, `services/projectHost.ts` (save via the Part Builder path, upload request), `services/ai/{assistantService,assistantTools,assistantSteps,applyService,datasheet}.ts`, `stores/assistant.ts`, `components/assistant/{PartPreview,ProposedChangeCard,AssistantPanel,ChatMessage}.vue`, `types/assistant.ts`.
- **Checked:** eslint, prettier, vue-tsc (desktop), tsc (project-api, parts); vitest for `packages/project-api` (all), `packages/parts/src/spec`, desktop `services/ai`, `stores/assistant*`, `stores/mcp`, `services/projectHost`, `components/assistant`. New tests: schema export, validation messages, create→validate→save round trip (incl. `.cirkupart` read-back), preview PNG headless and deterministic, read-only refusal, upload rules, and the plan's eval (scripted fake model makes a gizDuino, Apply, Blink on the Uno HEX toggles L13 about 1 Hz). Not run: full suite, builds, cargo (no Rust changed), the app.
- **Not done:** never tried in the running app, with the real API, a real datasheet PDF, or a real MCP client; the turntable and pin labels (`PartPreview.vue`) are untested visually (no component test); PNG preview has no pin text; script behaviours still inert; drafts live only for the session; Undo does not restore a part that Apply replaced.
- **For Andrei:** `npm test` (new files above), `npm run format:check`. No Rust changes in this step.
- **Verify in the app (Mico):** Assistant → Suggest → drop a PDF datasheet of a board on the input (chip appears) → "Make a part for this board". The card should show a spinning 3D preview with pin labels, steps "Create part …", `Save "…" to My parts` (and Add board if asked). Apply all → the part is in the Parts panel under My parts (badge "AI-made, unverified"); drop it in the scene, press Run with the default Blink; Undo (card button or Ctrl+Z) removes it again. Try a link drop (it should say to paste text) and Explain mode (it should refuse to make parts). Through MCP: ask the AI to call `create_custom_part` and `preview_custom_part` (Read only works); `save_custom_part_local` needs Read and write; `upload_custom_part` only opens My parts and shows a toast.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 6.5 local MCP server
- **Steps:** 6.5 and the Connect an AI app dialog (section D). Branch `phase-6/mcp`.
- **Changed:** new crate `src-tauri/mcp-link` (bridge, loopback server, token file; `cirku-mcp` dev bin), `commands/mcp.rs` + `main.rs` (`cirku mcp`) + `lib.rs`, Cargo workspace; `packages/project-api/src/mcp.ts` (protocol, tools, rate limits) + tests + `testing/stubHost.ts`; `packages/ui` Platform `mcp*`; desktop `stores/mcp.ts`, `services/mcpConfig.ts`, `components/assistant/ConnectAiDialog.vue`, Settings → AI and assistant no-key buttons (replace Coming soon), version label `AI (<client>)` in `project.ts`/`cloudSync.ts`/`VersionHistoryDialog.vue`. ADR-060.
- **Checked:** `cargo test -p cirku-mcp-link` (7 pass), `cargo check` (app, with arduino-data and sidecar copied as plain files, git-ignored), eslint, prettier, vue-tsc, `packages/project-api` + `packages/ui` tests (71, incl. the end-to-end through the real bridge binary), the touched desktop tests (35). Not run: full suite, builds, the app, a real Claude client.
- **Not done:** not tried with real Claude Desktop / Claude Code or in the running app; installed Windows build (GUI subsystem) stdio untested; no `listChanged` push when the app opens after the client; tool list not filtered by access; macOS/Linux untested.
- **For Andrei:** `cargo build -p cirku-mcp-link` first so the e2e test runs (it skips otherwise), then `npm test`, `cargo test --workspace`.
- **Verify in the app:** Settings → AI → Connect your own AI app; copy the Claude Code command, run it, then in Claude Code `/mcp` shows cirku connected; ask it to describe the project (read only), switch to Read and write and ask it to add an LED; Ctrl+Z undoes it; File → Versions shows AI (Claude Code) after sync.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 6.2, 6.3, 6.4, 6.6 assistant
- **Steps:** 6.2, 6.3, 6.4, 6.6 (UI sections A and B of [[AI Assistant and MCP v1]]). Branch `phase-6/assistant`.
- **Changed:** Rust `commands/ai.rs` (KeyStore trait + keychain, model list, SSE stream relay, cancel; tests with a memory double) registered in `lib.rs`; `packages/ui` Platform `ai*` methods (desktop + mock); desktop `services/ai/*` (tools, steps, context, stream accumulator, turn loop, apply, message format, Tauri provider), `stores/aiSettings.ts`, `stores/assistant.ts`, `components/assistant/*`, Settings → AI tab, Assistant item in the left rail (replaces Inspector), `types/assistant.ts`; `stores/project.ts` + `cloudSync.ts` + `VersionHistoryDialog.vue` (AI edit marker). ADR-058, ADR-059.
- **Checked:** eslint, prettier, vue-tsc; vitest for `services/ai`, `stores`, `components/layout`, `projectHost`, `packages/ui` (77 + 1 passing; new: streaming, Suggest card, one-step apply/undo, read-only refusal, real ERC warning fed back). **Not run:** `cargo check/test` (this worktree has no arduino-cli sidecar, so the build script stops; the Rust is unverified — Andrei please run `cargo test --lib ai`), full suite, builds, the app.
- **Not done:** section C (custom parts, 6.8) and D (Connect an AI, 6.5) — buttons say "Coming soon"; never tried against the real Anthropic API or in the app; Terminal chip has no own data; finished streams stay in `AiState.cancels` until the app closes (tiny); chat is not saved with the project; no per-step "Apply selected" dependency check (a failed batch changes nothing and shows the error).
- **Verify in the app:** Settings → AI: paste key, Save, "Connected · …", pick model, Remove key. Assistant: Explain "Why isn't my LED blinking?"; Suggest "Add an LED on D13 of my Uno" → Apply all → Ctrl+Z removes all of it; wire an LED with no resistor to see the warning and the model's fix.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 6.0 Uno speed
- **Steps:** 6.0. Branch `phase-6/uno-speed`.
- **Changed:** `packages/emulators/src/esp32/halGuest.ts` (UART count cache), `pi/python/cirkuCore.ts` + `net.ts` (pin and MQTT poll caches, `_horizon_ns`); new `apps/desktop/src/sim/boardSpeed.perf.test.ts` and `tools/perf/board-speed.mjs`; ADR-057, plan 6.0 ticked.
- **Numbers (4 s sim, headless, run alone):** before uno 2.1–2.5×, esp32 2.2×, pico 21–24×, pi 3.4–4.0×, demo 0.67–0.73×. After uno 2.9–3.4× (noise, code unchanged), esp32 24.8–26.1×, pico 26–30×, pi 6.2–6.8×, demo 1.20–1.31×.
- **Checked:** eslint, prettier, typecheck (emulators), `packages/emulators` tests, desktop esp8266/gate/network sim tests, the benchmark. Not run: full suite, builds (Andrei).
- **Not done:** avr8js lazy timers / idle skipping (reasons in ADR-057); not measured in the running app.
- **Verify:** `node tools/perf/board-speed.mjs --runs 3`; demo ≥ 1×.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — Phase 6.1 Project API commands
- **Steps:** 6.1 (engine only). Branch `phase-6/project-api`.
- **Changed:** `packages/project-api/src`: `command.ts` (output, readOnly, host commands, Author), `host.ts` (ProjectHost), `runner.ts`, `changes.ts`, `jsonSchema.ts`, `outputs.ts`, `registry.ts`, `api.ts` (author, history, changes), `commands/{inspect,assist,batch,host}.ts`, tests. Desktop: `services/projectHost.ts` (+test), `stores/project.ts` (`createRunner`). ADR-056, plan 6.1 ticked.
- **Checked:** project-api tests (57) and typecheck; desktop typecheck; the two touched desktop test files; eslint and prettier on touched files. Not run: full suite, builds (Andrei).
- **Not done:** `run_scenario`; Run/Compile buttons not moved onto the runner (dialog flows); `read_terminal` for Pi uses the serial buffer; cloud versions have no author yet (6.6); adapter's compile/start/screenshot not exercised in the running app; no assistant panel, AI settings or MCP server (wait for Mico).
- **Verify:** `npx vitest run` in `packages/project-api` (blink built through commands); `listCommandSchemas()` for the tool list.

---
## 2026-12-17 — Claude (Sonnet 5.5), Orca worker "Joshua" — ESP8266 code support
- **Steps:** 5.12 (new, approved by Mico). Branch `phase-5/esp8266`.
- **Changed:** `packages/esp32-hal` (`-DCIRKU_ESP8266` constants in `Arduino.h`, `WiFi.h` hostname, new `ESP8266WiFi.h`, `ESP8266HTTPClient.h`, `build.mjs --esp8266`); `packages/emulators` (`esp8266/esp8266Profile.ts`, `halGuest.ts` pin names, guest kind `esp8266-hal`); Rust `esp32_hal.rs` + `compile.rs` (FQBN `cirku:esp8266hal:nodemcu`); desktop `compilerService.ts` (specs, default sketch), `simSessionCore.ts` (UART pins, active-LOW LED, profile), `simulation.ts`, `toolchainService.ts`, `stores/compiler.ts`; `packages/ui` mock FQBN. ADR-054, plan step 5.12.
- **Checked:** emulators + desktop lint/typecheck/tests for the touched files, `cargo test --lib esp32_hal`; the two Zig tests ran (not skipped) with the app's downloaded Zig. Full `npm test` once at the end.
- **Not done:** not tried in the running app (no UI run); no ESP8266-only APIs beyond Wi-Fi / HTTP / MQTT (ESP8266WiFiMulti, mDNS, OTA, SoftwareSerial); Serial1 on GPIO2 not modelled.
- **Verify:** `npx vitest run src/esp8266` in `packages/emulators`; place a NodeMCU, open the code panel, Run: the board LED blinks (active LOW).

---
## 2026-12-17 — Claude (Opus 5.5), Orca worker — Zig on first use, interrupted downloads, short paths
- **Steps:** 5.2 follow-up (coordinator brief): Zig downloaded on first use; cut-off downloads of Zig and board cores detected and offered again; Pico compile on long Windows user paths fixed; rings fade outside the room; Phase 6.0 (Uno speed) and 7.6 items added. Branch `phase-5/screens`, pushed.
- **Changed:** Rust `commands/zig_toolchain.rs` (new), `commands/toolchain_dirs.rs` (new), `compile.rs` (core state/markers, `cirku:zig` in list/install/update/remove, compile guard, short build root, AVR meta last), `esp32_hal.rs` (installed Zig, short build root); Cargo deps ureq 2 + native-tls, zip 2, tar, lzma-rs; `tauri.conf.json` drops `resources/zig`; `prefetch-toolchains.mjs` zig only with `--only=zig`. UI: `BoardCoreId` + mock `cirku:zig`, `toolchainService.ts` (ESP32 → Zig, `isListedInSettings`, `canUpdate`, `parseMissingCoreError`), `stores/compiler.ts` (`requireCoreForCompile`), `SettingsDialog.vue`; `networkVisuals.ts` room fade, `useNetworkOverlay.ts` `roomBoundsFromModels`. Vault: ADR-052 (settled), ADR-053, [[Implementation Phases]], [[Network and Dashboard v1]] (2 screenshots), [[Project State]].
- **Checked:** lint, format:check, typecheck, `npm test` (108 files, 566 tests), `npm run test:perf` (3.07×), `cargo test --lib` (32 passed), `cargo clippy --all-targets` (clean), debug app build; Rust unit tests (marker / stamp / complete / zip / tar.xz / damaged download), new store and overlay tests; in the app over CDP: move of arduino-data, dialog, download killed at 82 MB and resumed, ESP32 + Pico compile, demo runs.
- **Not done:** core-marker cleanup and Remove not exercised in the app (would delete Mico's installed cores); macOS/Linux download untested (7.6).
- **Folders outside the app's own:** `%LOCALAPPDATA%\Cirku\{ad,b,zig}` on Windows (user's local app data, no admin).

---
## 2026-12-17 — Claude (Opus 5.5), Orca worker — Phase 5 Stage B: screens, exit gate in the app
- **Steps:** 5.2 (compile in the app), 5.5, 5.6, 5.7, 5.9 done; Phase 5 exit gate passes in the desktop app. Branch `phase-5/screens` (worktree `orca/workspaces/Cirku/phase5-screens`), `main` d043f9e (PR #27) merged in, pushed.
- **Changed:** `components/network/*`, inspector Network block, `components/packets/PacketInspectorPanel.vue`, `components/dashboard/*` + `services/dashboard.ts` + project-format `dashboard`, `components/code/PiCodePanel.vue`, `components/terminal/*` + `services/piShell.ts`, `pipInstall.ts`; `packages/scene/src/networkVisuals.ts` + `composables/useNetworkOverlay.ts`; Zig toolchain (`toolchains.json`, `prefetch-toolchains.mjs`, `commands/esp32_hal.rs`); COOP/COEP + CSP in `tauri.conf.json`; guest worker trampoline (`sim/sim.worker.ts`), async guest boot (`GuestEmulator.boot`, `SimSessionCore.bootGuests`, `channel.ts`); paho reconnect (`pi/python/net.ts`); ERC input pins; UART through a resistor; demo generator `tools/demo/make-phase5-demo.mjs`. ADR-052. Screenshots `06 Design/assets/phase-5-*.png`, as-built notes in [[Network and Dashboard v1]].
- **Checked:** lint, format:check, typecheck, `npm test` (106 files, 558 tests), `npm run test:perf` (2.96×), cargo check, `npx tauri build --debug --no-bundle`, then the app run over CDP (hidden window, port 9335).
- **Left:** Mico's answers (Zig bundle, CI prefetch, Pico path length, see Project State); Pico compile on long app-data paths; AVR speed.
- **Gotchas:** in WebView2 a worker started by a worker cannot load its script by URL — use the blob trampoline in `sim.worker.ts`. Headless Node hides this, so the gate test now boots guests with `bootGuests()` like the app. Every pin takes one wire end: dividers go on a breadboard. Snapshots omit unchanged sections. To drive the hidden app: `CDP_PORT=9335 node tools/cloud/cdp.mjs eval "<js with return>"`; nested worker targets are not listed, evaluate in the sim worker target instead.
- **Verify:** `node tools/demo/make-phase5-demo.mjs`, build the debug app, open `apps/desktop/perf/phase5-demo.cirku`, Run, open Dashboard.

---
## 2026-12-17 — Claude (Opus 5.5), Orca worker — Phase 5 Stage A: headless exit gate
- **Steps:** Phase 5 exit gate (headless part), branch `phase-5/engine` on top of 011fb47.
- **Changed:** sim-core network (packet `detail`, `wifi` event rows, `setStationLinkCut`, `scheduleOutage`/`cancelOutages`, auto-reconnect); `SimSessionCore` (board-to-board UART wires, bus pins as GPIO inputs, network state + packet rows in snapshots, publish/disconnect/outage/router commands); worker API, engine, new `stores/network.ts`, Pi boards run `main.py` from project files (`services/piFiles.ts`), ESP32 HAL firmware slot `wasm:<base64>`; layout types for the Stage B tabs; gate fixtures `packages/emulators/src/fixtures/gate/` (ESP32 gateway .ino/.wasm, Uno .ino/.hex, Pico .ino/.uf2) and `simSessionCore.gate.test.ts`. ADR-051.
- **Checked:** lint, typecheck, `npm test`, format:check, cargo check, `npm run test:perf`.
- **Left:** Stage B screens (`phase-5/screens`); ESP32 compiler bundling (Zig) and COOP/COEP land there.
- **Gotchas:** snapshots omit unchanged sections (visuals, network): keep the last one when testing. Fixtures were built with a scratch Zig and a scratch arduino-pico 3.9.5 install outside the repo.
- **Verify:** `npx vitest run apps/desktop/src/sim/simSessionCore.gate.test.ts`, `npm run test:perf`.

---
## 2026-12-17 — Claude (Opus 5.5), Orca worker — Phase 5 Stage A: engine (Pico, ESP32 HAL, network, broker, Pi Tier 1)
- **Steps:** 5.1, 5.3, 5.4, 5.8, 5.10, 5.11 done; 5.2 partial (compiler sidecar waits for Mico). Branch `phase-5/engine` (worktree `orca/workspaces/Cirku/phase5-engine`), pushed. No screens (ADR-015).
- **Changed:** `packages/emulators`: `mcu.ts`, `rp2040/*` (rp2040js, uf2, clean-room ROM from `tools/rp2040-bootrom`), `guest/*` (channel, GuestEmulator, guestNet, worker + Node launcher), `pi/*` (Pyodide runtime, Python shims), `esp32/*` (halGuest, profile); `packages/esp32-hal` (C++ HAL + `build.mjs`); sim-core network/broker/HTTP mock; `SimSessionCore` (board kinds rp2040/esp32-hal/pi, network from routers); `compile.rs` / `compilerService.ts` (uf2 output, pinned core versions); `vite.config.ts` (Pyodide assets); parts: `wifi_router`, category `network`. ADR-044 to ADR-047 and ADR-050.
- **Checked:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run format:check`, `cargo check`. Gates in `simSessionCore.network.test.ts` (MQTT ESP32 ↔ Pi; 10 boards at 1.25×), `simSessionCore.pico.test.ts`, `piTier1.test.ts`, `esp32Hal.test.ts`.
- **Left:** ESP32 compiler sidecar + Compile for HAL sketches; COOP/COEP for SharedArrayBuffer in the Tauri webview; Stage B after the screens are approved; router LEDs.
- **Gotchas:** guest workers spin up to 2 ms before `Atomics.wait` (Windows wake-up costs ~100 µs+); the strict real-time assertion runs only through `npm run test:perf` (file alone, `CIRKU_PERF_GATE=1`, ≥ 8 logical cores); inside `npm test` other files share the CPU and only a sanity floor is checked. HAL `loop()` rounds cost 10 µs simulated (each is a JS↔WASM call; at 1 µs five ESP32s ran at 0.7×). Rebuild `hal-mqtt.wasm` with `node packages/esp32-hal/build.mjs` and `CIRKU_WASM_CXX="<zig> c++"`. Vitest desktop tests default to jsdom; guest tests need `// @vitest-environment node`. Don't `git checkout` a file to drop a debug line if it has other uncommitted work.
- **Verify:** `npm run test:perf` (prints the ratio; 1.23–1.25× here), then the full checks above.

---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — 4.0a sim speed: avr8js optimised, target met
- **Steps:** 4.0a (done), branch `phase-4/sim-speed` from `main` b9b9037, pushed. Mico chose "optimise first, WASM plan if it falls short"; the target was met, so no WASM plan.
- **Changed:** `packages/emulators/src/avr/fastInstruction.generated.ts` + generator `tools/avr/gen-fast-instruction.mjs` (table-decoded copy of avr8js's instruction set, pc wrap without a division, tick only when due); `AvrEmulator` (`core: 'fast' | 'avr8js'`, `pinStateVersion`, ATmega2560 data space via profile `ioBytes`); `partBridge.ts` (skip re-reading unchanged pins, cached key part, cached pin states); `SimSessionCore` (reuse solve and pin readings; options `avrCore`, `reuseSolve` for the reference path); benchmark `tools/perf/sim-bench.mjs` with `apps/desktop/src/sim/fixtures/`; fixtures `perf-room-monitor-uno.hex` (+ .ino), `blink-nano.hex`, `blink-mega2560.hex` (from the app's build cache). ADR-041; results in [[Perf Check 50 Parts#Step 4.0a follow-up: sim speed, avr8js optimised (2026-12-16)]].
- **Result:** world project 0.55× → **1.00×** real time in the release app (back to back, 27–31 % background CPU), ~1.19× max; High 92 / 136 fps while running. Node benchmark 0.317× → 0.734× (2.32×) at 55–62 % background.
- **Left:** review + PR by Mico. Not measured on an idle machine, the UHD 620 laptop or macOS/Linux. Possible next lever: lazy avr8js timers. To check (not changed): each board's bridge steps every part, visuals last-board-wins.
- **Gotchas:** the world project has **three** boards (Uno + Mega + Nano, the last two get the default Blink); a Node benchmark of the Uno alone is ~5× too optimistic. The Mega was boot-looping until this branch (stack outside avr8js's data array). PowerShell variables are case-insensitive (`$P` overwrote `$p`), and Cirku is single-instance: close the "before" app before starting the "after" exe, or the second launch just hands off to the first. After updating avr8js, re-run the generator or `fastInstruction.test.ts` fails.
- **Verify:** `npm test` (golden digests in `simSessionCore.test.ts`, opcode equivalence in `fastInstruction.test.ts`, Mega Blink in `avr.test.ts`); `node tools/perf/make-world-perf-project.mjs` then `node tools/perf/sim-bench.mjs --runs 3 --project apps/desktop/perf/world-fifty-parts.cirku --baseline <worktree of origin/main>`; release app + `tools/perf/measure-sim-fps.mjs` as in 4.0a.

## 2026-12-16 — Claude (Opus 5.5), Orca worker — Updating an uploaded part
- **Steps:** none from the phase plan; "Updating an uploaded part" in [[Accounts and Cloud v1]] section D (approved by Mico, "ok"), branch `phase-4/part-reupload` (on top of `phase-4/storage-cleanup`). Worked in worktree `orca/workspaces/Cirku/part-reupload`, local branch `phase-4/part-reupload-local`, because `Cirku-p3` already has `phase-4/part-reupload` checked out (left untouched).
- **Changed:** migration `20261216200000_part_reupload.sql` (`custom_parts.content_sha256`, upload limit and `get_shared_part` include it); `cloudPartsService.ts` (content-hashed paths, file first then row, removes the new file if the row is refused, `partChangedSinceUpload`; leaving the cloud deletes the row only and storage cleanup removes the file); `cloudParts` store (`changed`, `isChanged`, `uploadNewVersion`, forced cleanup after it); `PartCard.vue` ("Changed" badge, "Upload new version" menu item); `PartsPanel.vue`; regenerated `database.types.ts`. Vault: ADR-040, [[ERD]] + `cirku.dbml`, as-built note in [[Accounts and Cloud v1]].
- **Checked:** unit tests (`cloudPartsService.test.ts` new, `cloudParts.test.ts`, `PartCard.test.ts`); `npm run test:rls` 36 pass (`part-reupload.test.mjs`: new version replaces the copy and the old file goes only after the row moves; a project embedding v1 and its share link still serve v1; going back to a queued version keeps its file; pre-hash uploads migrate; another user cannot point at, replace or free my files). In the app (frontend in headless Edge on 1421 / CDP 9334 against the local stack, because another session's `cirku-before.exe` from `glassfish` holds the single instance and CDP 9333): upload → no badge; edit → badge; menu → Upload new version → progress bar, toast, badge gone, visibility kept, old file removed. Screenshot `06 Design/assets/phase-4-part-reupload.png`.
- **Left:** deploy (Mico): `npx supabase db push`, new app build; no function changes. The part was edited with the custom-parts store's `save` (what the builder calls), not by clicking through the builder.
- **Gotchas:** `tools/cloud/cdp.mjs` picks the first page target, and headless Edge's first page is `edge://sync-confirmation-dialog`; filter by the app URL. Synthetic `pointerdown` events don't open the reka-ui dropdown; use CDP `Input.dispatchMouseEvent`.
- **Verify:** `npm run test:rls`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run format:check`.
---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Storage cleanup (no UI)
- **Steps:** none from the phase plan; storage cleanup approved by Mico ("yup"), branch `phase-4/storage-cleanup` from `main`.
- **Changed:** migration `20261216190000_storage_cleanup.sql` (queue table, delete triggers, owner-scoped reference check, owner lock, `save_project_version` now definer with ref checks, `storage_used()` without queued files, service-only worker rpcs, `share_owner`); Edge Function `supabase/functions/storage-cleanup`; `share` signs only the owner's files; app: `storageCleanupService.ts` (calls the function, at most every 10 min, forced after deleting a cloud project or part), `AssetMissingError` plus one forced re-upload retry in `cloudSync`; regenerated `database.types.ts`. Vault: ADR-039, [[ERD]] + `cirku.dbml` (queue table, functions, `thumbnail_path` is `<uid>/<id>.png` without the bucket), [[Architecture]].
- **Checked:** `npm run test:rls` 31 pass (8 new in `storage-cleanup.test.mjs`), also after `supabase db reset`; `npm run lint`, `npm run typecheck`, `npm test` (394), `npm run format:check`. Not clicked through in the app (no UI change).
- **Left:** deploy to the cloud project (Mico): `npx supabase db push`, `npx supabase functions deploy storage-cleanup --no-verify-jwt`, `npx supabase functions deploy share --no-verify-jwt`; optional schedule. Re-upload of edited custom parts is a separate task.
- **Gotchas:** the local Edge runtime serves `supabase/functions` of the worktree that ran `supabase start`; restart the stack from your worktree to test function changes. `storage.objects` rows cannot be deleted with SQL (use the Storage API). The local stack was left running from this worktree.
- **Verify:** `npx supabase start` from this worktree, `npm run test:rls`.
---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Sign-out confirmation
- **Steps:** none from the phase plan; the "Sign-out confirmation" bullet of [[Accounts and Cloud v1]] section A (approved by Mico), branch `phase-4/sign-out-confirm`.
- **Changed:** `components/account/SignOutDialog.vue` (+ shadcn-vue `components/ui/alert-dialog/`), mounted in `EditorShell`; the avatar menu and Settings → Account call `auth.requestSignOut()`; Cancel closes it, Sign out calls the existing `signOut` (and its "Signed out" toast). Unsynced count = `cloudSync.unsyncedChanges`: edits to the open cloud project since its last successful sync, from a new `project.editCount` (commands, undo/redo, code edits; not camera moves, saves or opening files); a save that is syncing, offline or failed counts at least 1; local-only projects count 0. Fixed on the way: `EditorShell` refreshed the sync state on every edit (array getter in `watch`), which reset the count and turned an Offline / Sync error icon back to Synced.
- **Checked:** unit tests (`SignOutDialog.test.ts`, `cloudSync.test.ts`, `project.test.ts`); in the app against the local stack: both entry points, "3 changes haven't synced…" after 3 edits, Cancel stays signed in, Sign out → "Signed out" toast, local project kept. Screenshot `06 Design/assets/phase-4-sign-out-confirm.png`. The app ran as the frontend in headless Edge (mock platform) because another session's Cirku dev app was running from the main checkout and Tauri's single-instance would have handed my launch to it.
- **Left:** nothing. The local Supabase stack was left running (another session may use it).
- **Verify:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run format:check`.
---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Accounts and cloud (4.1–4.9)
- **Steps:** 4.1–4.9 done on `phase-4/cloud` (one commit per step: a9a4fc8 4.1, 55e4dfd 4.2, 0912d3f 4.3, 56e09b6 4.4, e32905b 4.5, 02e2e41 4.6, 5998c53 4.7, 31b4db6 4.8, 77152b5 4.9), then fixes after checking in the real app, docs, and `main` merged in. Paused once for Mico (2759b0b) and resumed when he said so.
- **Changed:** `supabase/migrations/` (8), `supabase/functions/{share,delete-account}`, `supabase/tests/` (RLS, `npm run test:rls`), `packages/supabase-client`, platform layer (keychain, deep links, opener), Tauri (`deep-link`, `single-instance`, `keyring`), cloud services/stores/components in `apps/desktop`, `apps/share-page/`. Vault: ADR-033 to ADR-038, [[ERD]] + `cirku.dbml` + [[Architecture]] as built, [[Accounts and Cloud v1]] "As built" section, 4.1–4.9 ticked, 17 screenshots `06 Design/assets/phase-4-*.png`.
- **Checked in the app** (`npm run dev` + local stack, CDP only, no mouse): magic link through the real `cirku://auth-callback` deep link, keep-in-cloud, sync, conflict (Keep mine), version history, Open from cloud, account storage, share link, read-only open signed out through `cirku://open/<slug>`, Remix, share page (headless Edge), part visibility + upload, limit toast. Fixed on the way: Open from cloud listed other users' public projects (46dd5d5); Enter on a part's visibility button also placed the part (5009dbb); clients could insert `project_versions` directly and skip the size/storage limits (c84720a, migration `20261216180000`); a flaky RLS part test (c0de963); banner spacing.
- **Left:** Mico's cloud setup and PR (see [[Project State]]); GitHub/Google sign-in untested (needs OAuth apps); limits are placeholders; edited custom parts are not re-uploaded automatically; unused model files are not garbage-collected.
- **Gotchas:** after an unclean shutdown the Vite dep cache held a zero-filled `fflate.js` (app stayed blank): delete `apps/desktop/node_modules/.vite`. `supabase start` may leave `supabase_edge_runtime_cirku` stopped: `docker start supabase_edge_runtime_cirku`. Starting Docker Desktop also starts other projects' containers (restart policies). `tauri dev` writes `cirku://` to HKCU for this worktree's exe. Keychain service `io.github.m1cko25.cirku` (tester signed out, cleared). `tools/cloud/cdp.mjs` drives the app over CDP (start with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`).
- **Verify:** `npx supabase start`, `npm run test:rls` (23 pass), `npm run lint`, `npm run typecheck`, `npm test`, `npm run format:check`, `cargo check` in `apps/desktop/src-tauri`.
---
## 2026-12-16 — Claude (Opus 5.5), project thread — Fix false "Conflicting power rails" (ADR-030)
- **Why:** Mico's bench supply (12 V) into the LM2596 IN+ was blocked from running ("12 V and 40 V tied together").
- **Changed:** `isPowerSourcePin` in `packages/sim-core/src/circuit/netSolver.ts`; `direction?: string` on `PartPin` (`packages/parts/src/types.ts`); `direction: "input"` on buck `IN_P` (manifest voltage removed) and 7805 `IN`; test `powerInputs.test.ts` (fails before the fix). ADR-030.
- **Checks:** lint, typecheck, 339 tests, format pass.
- **Next:** buck/7805 outputs should only be live when their input is powered (and above dropout); boards should draw current from the bench supply (open question 5 from step 3.11).

---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Bench power supply (step 3.11)
- **Steps:** 3.11 done on `phase-3/bench-psu`. `origin/main` (PR #14 merged) was merged in first.
- **Changed:**
  - **Part** `packages/parts/src/power/bench_psu/` (part.json, model.glb, thumbnail.png). Pins `positive` (power, 30 V max), `negative` (gnd), `earth` (gnd). Properties `v_set` 5, `i_limit` 1, `output_on` true, `v_max` 30, `i_max` 5 (+ `propertyMeta.ts`). Model from `tools/blender/cirku_parts/power.py` `build_bench_psu` (registered in `build_family.py`): panel texture, `screen_v` / `screen_a`, `light_cv` / `light_cc` / `light_output`, `ctrl_voltage` / `ctrl_current` (rotate) / `ctrl_output` (press), posts with side pins (-Y = front). Sources `assets-src/power/bench_psu.blend` + textures (LFS).
  - **sim-core** `circuit/netSolver.ts` (ADR-029): `isBenchSupplyManifest`, `resolveBenchSupplySettings`, `NetSolverInput.benchSupplies` (live settings), `NetSolverResult.supplies` (cv/cc/off, V, A), `LedEvaluation.anodeSourceNetId`, `NetDriver.currentLimited`. Tests `circuit/benchSupply.test.ts` (open circuit, CV resistive, series/parallel, LED CV, CC, live override, short, output off, earth, LED without resistor, 12 V into Uno 5V / GPIO, determinism).
  - **scene** `benchSupplyVisuals.ts` (+ test): canvas 7-segment readouts, lights, knob rotation, `findBenchSupplyControl`. `ViewportPartItem.benchSupply`; SceneRig wheel on knobs while running (capture listener on the canvas parent, so no zoom) and OUTPUT click; new emits `benchSupplyKnob`, `benchSupplyOutputToggle` (also on CirkuViewport).
  - **desktop** `services/benchSupply.ts` (+ test), `components/inspector/BenchSupplyOutputSection.vue`, `LiveReadingTile.vue` (now also used by the sensor readings), `PartPropertiesSection` `excludeKeys`, simulation store (`benchSupplyLive`, `benchSupplyById`, `getBenchSupplySettings`, `setBenchSupplySetting`, live changes written to the project on Stop), ERC uses the set voltage and live settings, ViewportContainer wiring. Store test in `simulation.test.ts`.
- **Left:** Mico's review + PR. Choices to confirm are listed in [[Bench Power Supply v1#Built (step 3.11, 2026-12-16)]]. Boards/modules draw no modelled current (an Uno on the supply shows 0 A). No Part SDK behaviour module: the electrical behaviour is in the solver (the behaviour API cannot express a current-limited source; registering one would also force the slower non-worker AVR path).
- **Gotchas:**
  - A fresh worktree has no `src-tauri/binaries/arduino-cli-*.exe` or `resources/arduino-data` (git-ignored); `tauri dev` fails in the build script until they are copied in.
  - Port 1420 may be taken by another worktree's Vite; run `npx tauri dev --config '{"build":{"devUrl":"http://localhost:1430","beforeDevCommand":"npx vite --port 1430 --strictPort"}}'` from `apps/desktop`.
  - Over CDP, a text field's `@blur` does not fire with `el.blur()` when the window is in the background; dispatch `new FocusEvent('blur')`. `Input.dispatchMouseEvent` (wheel/click) works without touching the real mouse.
  - `add_part` ignores `properties`; use `set_part_property` afterwards.
  - `build_family.py` rewrites `assets-src/build_report.json` with only the parts you built; revert it unless you build `all`.
- **Verify:** `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (66 files, 336 tests), `cargo check`. In `npm run dev`: add the bench supply, a 220 Ω resistor and a red LED (+ → R → LED anode, cathode → −), Run: 5.00 V / 0.014 A, CV. Type 0.005 in Current limit: CC badge, 3.10 V, LED dimmer. Model: `blender -b --factory-startup -P tools/blender/build_family.py -- bench_psu` prints `"ok": true`.

---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Merge origin/main (PR #15, Phase 2 milestone 2) into phase-3/parts-world
- **Why:** PR #14 conflicted with main after PR #15 (2D breadboard view, push button/pot, plotter, ERC, toolchain manager, ADR-020 Monaco trim) was merged.
- **Resolved, keeping both sides:**
  - **ADRs:** main's ADR-020 (Monaco trim) is kept. This branch's Phase 3 ADRs are renumbered to **ADR-021 to ADR-028** (breadboard, Part SDK, WorldSimulation, AVR bridge, vendored libs, custom parts, graphics, CSP-safe bundle). References in code and the vault are updated.
  - **Settings:** one dialog (`components/layout/SettingsDialog.vue`) with **Compilers | Graphics** tabs. `editorStore.setSettingsOpen(open, section?)` picks the tab, and the status-bar fps button opens Graphics. The old `components/settings/SettingsDialog.vue` was removed.
  - **Simulation store:** keeps main's `solveCurrentCircuit` → `applySolvedVisuals` → `recomputeAndSync` split (LEDs, buzzer, live pin readings, badges, button/pot inputs, ERC pre-run check). Part visuals come from the cycle-accurate AVR bridges (ADR-024), and parts are looked up through `getEffectiveManifestCatalog()` so custom parts work.
  - **Viewport:** main's 3D/2D split with badges, plus this branch's CirkuViewport props (graphics, models, zones, people, day/night), drag-and-drop import and the occupied-pin tooltip.
  - **Tests:** main's push button/pot test moves the pot's 5V wire to `ICSP_5V` because of the one-wire-per-pin rule (step 3.5).
- **Checks:** npm install, lint, typecheck, test (63 files / 311 tests), format:check and cargo check all pass.
- **Not checked:** the merged PartInspector (Live readings + Live Control) and ViewportContainer (3D/2D split + world props) were not checked by eye in the app.
- **Note:** during the merge, another agent briefly wrote a second Part Spec builder (`spec/sandbox*.ts`, `partSpecBuilder*.ts`) into this worktree, then removed it. None of it is in the merge commit. Reported to the coordinator.
- **Next:** Mico re-checks PR #14. Stage B is complete.
---
## 2026-12-16 — Claude (Opus 5.5), Orca worker — Phase 3 Stage B: custom parts, graphics quality, world speed check, exit gate (steps 3.9, 3.10)
- **Steps:** 3.9 and 3.10 done on `phase-3/parts-world`; the Phase 3 exit gate was checked in the release build.
- **Changed:**
  - **3.9 Custom parts** (`374749e`, ADR-026): `packages/parts/src/spec/` (zod DSL, pure geometry, JSON Schema), `packages/parts/src/custom/` (`.cirkupart` zip via fflate, checklist, manifest), behaviour templates; `packages/scene/src/{partSpecGlb.ts,partSpecBuild.worker.ts,PartBuilderViewport.vue}`; desktop `PartBuilderScreen.vue`, `stores/{partBuilder,customParts}.ts`, `services/{customPartsService,partBuilderService,behaviourSandbox}.ts`, "My parts" chip, "+ New part", ContextMenu on custom cards; `capabilities/default.json` adds only `$APPDATA/custom-parts(/**)` + `fs:allow-write-file`, `fs:allow-read-dir`; optional `customParts` in the project schema. Screenshot `06 Design/assets/phase-3-part-builder.png` (dev:web, mock platform).
  - **3.10 Graphics + speed check** (`38875ad`, ADR-027, ADR-028): `packages/scene/src/graphics.ts` (profiles, `resolveFrameLimit`, `simplifyLighting`), SceneRig/CirkuViewport wiring (shadows, shadow-map size, pixel ratio, frame cap, grid detail, far-detail culling); desktop `services/graphicsQuality.ts` (`AutoQualityController`), `stores/graphics.ts`, `components/settings/SettingsDialog.vue`, File → Settings… (Ctrl+,), StatusBar fps button + tooltip + Auto note/Undo. `tools/perf/make-world-perf-project.mjs` (room + person + day/night + 50 parts with Uno/PIR/DHT22 sketch). Results and method in [[Perf Check 50 Parts]]; screenshot `06 Design/assets/phase-3-world.png` (release build).
  - **Release-only bugs fixed:** blank window (eval in `ndarray-ops` under the CSP → `modelImportShared.ts`, `gltfIO.ts`, lazy fallback, `cspSafeImports.test.ts`); DHT library not found (`strip_verbatim_prefix` in `compile.rs` + Rust test); per-frame shader recompiles from the person path (SceneRig path signature); frame caps below target on 144 Hz.
- **Left:** Mico's review + Phase 3 PR. Open questions: simulation loop in a Web Worker (High is 23–35 fps while one Uno runs; 104 fps idle), lockstep worker for script behaviours (inert now), UHD 620 + 8 GB test, Settings → Compilers section.
- **Gotchas:**
  - Always check bundling/worker/resource changes in the release build (`npm run build -- --no-bundle`); dev hides CSP and `\\?\` path problems.
  - To measure without taking over the screen: start `cirku.exe` with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling"` and drive it over CDP (Pinia is at `document.querySelector('#app').__vue_app__.config.globalProperties.$pinia`). CDP `Page.captureScreenshot` works for hidden windows; Windows window capture of WebView2 gives a blank image.
  - One wire end per pin: a second sensor's VCC goes to `ICSP_5V` or `3V3` on the Uno.
  - Auto graphics cannot help while the simulation runs: the frame time is CPU (AVR sim), not GPU.
  - Graphics setting lives in localStorage (`cirku.graphics.v1`) of the app's WebView2 profile, shared by dev and release builds.
- **Verify:** `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (59 files, 294 tests), `cargo test` (8/8), release build `npm run build -- --no-bundle` and open `apps/desktop/perf/world-fifty-parts.cirku` (after `node tools/perf/make-world-perf-project.mjs`), press Run: Serial shows "Motion: someone is here" and the temperature follows the day.

---
## 2026-12-16 — Gemini 4 Neon (High) — Phase 3 Stage A: World panel, walking-person UI, Model Import Worker & Model Setup (steps 3.5 UI, 3.6, 3.7, 3.8)
- **Steps:** Merged `origin/phase-3/plan`; completed **3.5 (UI)**, **3.6**, **3.7**, and **3.8** on branch `phase-3/parts-world`.
- **Changed:**
  - **Merge `origin/phase-3/plan`** (`9b871c7`): resolved single conflict in [[Implementation Phases]] keeping both sides cleanly; confirmed unique sequential ADRs (`ADR-001`–`ADR-025`).
  - **3.5 (UI) & 3.6 — World Panel, Environment Zones, Day/Night & Walking-Person UI** (`1e26c5e`):
    - Backwards-compatibly extended `environmentSchema` in `packages/project-format/src/schema.ts` with `soilMoisturePct`, `dayNight`, `zones`, and `people`.
    - Added 7 undoable Project API commands in `packages/project-api/src/commands/world.ts` (`update_environment`, `add_zone`, `update_zone`, `remove_zone`, `add_person`, `update_person`, `remove_person`) with unit tests (`world.test.ts`, `api.test.ts`).
    - Added 3D day/night lighting (`computeDayNightLighting`), translucent resizable zone boxes with 6 draggable face handles (`createZoneVisualGroup`, `applyZoneHandleDrag`), simple grey walking-person figure (`createPersonFigureGroup`), and dashed waypoint path with floor-click draw mode, dot dragging, and right-click dot deletion in `packages/scene/src/{worldVisuals.ts,SceneRig.vue,CirkuViewport.vue}` (+ `worldVisuals.test.ts`).
    - Added **WORLD** (sun icon) to `LeftRail.vue`, `WorldPanel.vue`, `SparklineChart.vue`, `worldService.ts` (+ `worldService.test.ts`), live `WorldSimulation` sync & 60-second sparklines in `stores/simulation.ts`, and live sensor reading tiles + `"Environment here"` active-zone block in `PartInspector.vue`.
  - **3.7 & 3.8 — Model Import Web Worker, Meshopt Compression & Model Setup** (`1c1f46b`):
    - Added GPL-3.0-compatible MIT dependencies in `@cirku/scene`: `@gltf-transform/core@4.5.1`, `@gltf-transform/extensions@4.5.1`, `@gltf-transform/functions@4.5.1`, `meshoptimizer@1.3.0`.
    - Built pure GLB/glTF/OBJ/STL → centered, floor-seated (`Y = 0`), Meshopt-compressed GLB converter + Web Worker (`packages/scene/src/{modelImport.ts,modelImport.worker.ts,modelImportClient.ts,modelImport.test.ts}`), `MeshoptDecoder` in `modelCache.ts`, 50 k triangle budget warning, and STL/OBJ unit conversion (`mm`/`cm`/`m`/`in`) with live size preview.
    - Added `scene.models` schema, undoable commands (`add_model`, `update_model`, `remove_model`), `Platform.readBinaryFile` (`packages/ui/src/platform/*`, `fs:allow-read-file` in `capabilities/default.json`), File → **Import model…**, Explorer drag-and-drop onto viewport, `ModelImportDialog.vue`, ScenePanel **Models** list (room models locked by default), `ModelInspector.vue`, 3D scene model rendering + surface snapping + unlocked gizmo transform, `WorldSimulation` AABB obstacle sync for HC-SR04/PIR (`modelImportService.ts` + `modelImportService.test.ts`), and full-window `ModelSetupScreen.vue` + `ModelSetupViewport.vue` (Surfaces, Zones, Mount points, Moving parts with live preview slider, General settings, sidecar `.cirku-model.json`).
- **Left:** Stage B on `phase-3/parts-world`: step **3.9** Custom Part Builder (`spec.json` DSL, sandboxed worker scripts, `.cirkupart`, `$APPDATA/custom-parts/`), step **3.10** Settings → Graphics (`Low · Medium · High · Auto`) + 50-part World perf check in [[Perf Check 50 Parts]], final Phase 3 exit-gate verification, ADRs, and screenshots (`phase-3-world.png`, `phase-3-part-builder.png`).
- **Gotchas:**
  - Sidecar `.cirku-model.json` writes next to the imported source file when the Tauri fs scope allows it and gracefully falls back to `.cirku`-embedded setup metadata if the source folder is outside granted write scope.
  - `@gltf-transform/core` logs a harmless browser externalization note for optional `node:fs`/`node:path` during Vite bundling (`WebIO` uses pure browser APIs at runtime).
- **Verify:** `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (49 files, 236 tests), `npm run build:web`, `cargo check`, `cargo test` (7/7), `cargo clippy --all-targets -- -D warnings`.

---
## 2026-12-16 — Gemini 4 Neon (High) — Phase 3 parts, world engine, vendored Adafruit libs & exit gate (steps 3.0–3.5)
- **Steps:** 3.0, 3.1, 3.2, 3.3, 3.4 done; 3.5 partial (engine complete, path/time UI deferred per ADR-015) on branch `phase-3/parts-world` (from `origin/phase-3/plan`).
- **Changed:**
  - **3.0 — One wire end per pin or breadboard hole** (`16ed13f`):
    - Extracted pure breadboard hole geometry to `packages/parts/src/breadboard.ts` (`@cirku/parts/breadboard`, ADR-021); `packages/scene/src/breadboardSnap.ts` re-exports from it.
    - Added pin/hole/part-leg occupancy helpers and legacy `.cirku` diagnostics in `packages/project-api/src/occupancy.ts` (+ `occupancy.test.ts`), enforced in `packages/project-api/src/commands/wires.ts` (`add_wire`).
    - Wired 3D wire-tool red highlight, `not-allowed` cursor, and exact tooltip `"Already connected — use another hole in this row"` in `packages/scene/src/{partVisuals.ts,SceneRig.vue,CirkuViewport.vue}` and `apps/desktop/src/{services/wireService.ts,components/viewport/ViewportContainer.vue}` (with `getWirePinInteractionState` exported for future 2D view); surfaced legacy project occupancy Problems warnings in `EditorShell.vue`, `BottomPanel.vue`, `stores/editor.ts`, and `stores/projectFiles.ts`.
  - **3.1 — Part SDK v1 & skill** (`116c4cb`):
    - Added `packages/parts/src/sdk/{schema.ts,behaviour.ts,index.ts,sdk.test.ts}` (`@cirku/parts/sdk`, ADR-022) using existing workspace `zod@^4.6.7` (MIT, GPL-3.0 compatible; no new npm packages installed). Validated all **79** existing `part.json` manifests (0 errors, 0 unregistered `PROPERTY_META` keys).
    - Extended `eslint.config.js` determinism guard (blocking Vue, DOM, Three.js, Tauri, `Math.random`, `Date.now`) to `packages/parts/src/sdk/**/*.ts` and `packages/parts/src/behaviours/**/*.ts`.
    - Authored [[add-a-part]] (`vault/03 Skills/add-a-part.md`) and indexed it in [[Skills Index]].
  - **3.4 & 3.5 engine — Spatial environment, walking-person agent, day/night cycle** (`79fb1f6`, `36f8059`):
    - Added `packages/sim-core/src/world/{environment.ts,walkingPerson.ts,dayNight.ts,worldSimulation.ts}` (+ `environment.test.ts`, `world.test.ts`, ADR-023): `EnvironmentModel` (global ambient + nested box/sphere zones resolved by `priority ASC → volume DESC → id ASC`, `blendRadiusM` feathering, lux/normalized conversions, stateless seeded noise), `WalkingPersonAgent` (waypoint interpolation, `DEFAULT_WALKING_PERSON_PATH`, `createDefaultDemoWalkingPerson`, analytic cylinder & AABB raycast colliders), `DayNightCycle` (accelerated `dayLengthSimSeconds` driving light/temperature), and `WorldSimulation` implementing `WorldContext`.
  - **3.2 — Sensors** (`be84325`):
    - Added pure deterministic Part SDK v1 behaviours in `packages/parts/src/behaviours/{dht.ts,ldr.ts,pir.ts,ultrasonic.ts,soil.ts,index.ts,sensors.test.ts}` (`@cirku/parts/behaviours`): DHT22/DHT11 cycle-accurate 40-bit one-wire protocol, CdS LDR voltage divider, PIR FOV/hold/retrigger digital output, HC-SR04 343 m/s trigger-to-echo raycast timing, and resistive soil moisture ADC & comparator.
  - **3.3 — Actuators/displays, AVR bridge & 3D visual bindings** (`03ebbe5`):
    - Added `packages/parts/src/behaviours/{relay.ts,servo.ts,buzzer.ts,oled.ts,neopixel.ts,actuators.test.ts}`: relay (switching COM/NO/NC live in `solveCircuit`), servo (1–2 ms / 50 Hz pulse→angle), buzzer (toggle/PWM tone state + optional Web Audio in `apps/desktop/src/services/buzzerAudio.ts`), SSD1306 I2C 128×64 framebuffer, and NeoPixel WS2812 RGB bit decoder.
    - Extended `packages/emulators/src/avr/{profiles.ts,AvrEmulator.ts}` with hardware `AVRTWI` I2C (`registerI2cDevice`, `drainI2cTransactions`, `SDA`/`SCL` aliases), `addPinCycleListener`, `schedulePinChange`, `getAdcChannelForPin`, and added `AvrPartRuntimeBridge` (`src/avr/partBridge.ts`, `src/partBridge.test.ts`, ADR-024); added `Rng.nextInt` in `packages/sim-core/src/rng.ts`.
    - Added runtime 3D visual bindings in `packages/scene/src/{camera.ts,partVisuals.ts,SceneRig.vue,partVisuals.test.ts}` (zero `.glb`/`.blend` edits): `applyServoAngle` (`anim_horn`), `applyRelayVisual` (`light_power`/`light_status`), `applyOledScreen` (live 128×64 `DataTexture` on `screen`/`M_Screen`), and `applyNeoPixelColors` (`light_px0..N`/`M_Emit_px0..N`); wired `AvrPartRuntimeBridge` + `partVisualByPartId` into `apps/desktop/src/stores/simulation.ts` and `ViewportContainer.vue`.
  - **Vendored Adafruit libraries & headless Phase 3 exit gate** (`d81d5cc`):
    - Vendored 5 official Adafruit libraries under `apps/desktop/src-tauri/resources/arduino-libraries/` with `VENDORED_LIBRARIES.json` and `THIRD_PARTY_LICENSES.md` (all GPL-3.0 compatible, ADR-025):
      1. `DHT_sensor_library` **v1.4.7** — MIT
      2. `Adafruit_Unified_Sensor` **v1.2.0** — Apache-2.0
      3. `Adafruit_SSD1306` **v2.5.18** — BSD-3-Clause
      4. `Adafruit_GFX_Library` **v2.0.1** — BSD-2-Clause
      5. `Adafruit_BusIO` **v1.17.4** — MIT
    - Bundled `resources/arduino-libraries/` in `apps/desktop/src-tauri/tauri.conf.json`, updated `apps/desktop/src-tauri/src/commands/compile.rs` (`find_bundled_arduino_libraries` → `--libraries`), and excluded the vendored C++ directory in `.prettierignore`.
    - Added real Uno sketches + offline-compiled `.hex` fixtures in `packages/emulators/src/fixtures/{phase3-pir-dht22-uno,phase3-ssd1306-uno}/` and `packages/emulators/src/phase3ExitGate.test.ts`: live offline `arduino-cli` compile (with clean `.hex` fixture fallback when `arduino-cli` is not prefetched in CI), Uno + PIR + DHT22 simulation against `WalkingPersonAgent` + accelerated `DayNightCycle` (PIR `0→1→0`, temperature delta `>8 °C`, byte-identical serial output across two runs with `seed = 42`), and Uno + Adafruit SSD1306 I2C pixel/text framebuffer determinism check.
  - **Vault:** Recorded **ADR-021** through **ADR-025** in [[Decisions]], ticked `3.0`–`3.4` and marked `3.5` partial in [[Implementation Phases]], updated [[Project State]].
- **Left:** Review/merge `phase-3/parts-world`; get Mico's approval on [[World and Custom Parts v1]] (ADR-015); then implement 3.5 path/time UI, 3.6 Environment panel, 3.7 Model import pipeline (GLB/glTF/OBJ/STL), 3.8 Model setup screen, and 3.9 Custom parts builder. Note: no separate 2D SVG wiring view exists yet in the app (`getWirePinInteractionState` is ready for it).
- **Gotchas:**
  - `.github/workflows/ci.yml` runs `npm test` in the `check` job without prefetching the `arduino-cli` sidecar; `phase3ExitGate.test.ts` automatically runs live offline `arduino-cli` compilation whenever the prefetched sidecar + AVR core exist (verified locally on Windows) and falls back cleanly to the committed `.hex` fixtures otherwise so CI always runs the full AVR + world simulation deterministically.
  - Wave 2 GLB models already include `anim_horn` (rotated around Three.js Y-axis), `screen`/`M_Screen`, `light_px0..N`/`M_Emit_px0..N`, and `light_power`/`light_status` — runtime visual bindings need zero Blender/GLB changes.
  - No new third-party npm packages were added in this work (reused workspace `zod@4.6.7`, MIT).
- **Verify:** `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test` (44 files, 210 tests including live offline `arduino-cli` compile + Phase 3 exit gate), `npm run build:web`, `cargo test` & `cargo clippy --all-targets -- -D warnings` (in `apps/desktop/src-tauri`).

---
## 2026-12-16 — Gemini 4 Neon — Phase 2 screens, local compile & toolchain manager (steps 2.4–2.11)
- **Steps:** 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10 (Windows sidecar verified locally; macOS/Linux CI fetch configured), 2.11 done on branch `phase-2/screens`.
- **Changed:**
  - **2.4 (Breadboard snapping, 3D wiring & 2D SVG Breadboard + Split):**
    - `packages/scene`: added through-hole breadboard pin snapping (`src/breadboardSnap.ts`, + 5 tests), 3D jumper cable geometry (`src/wireGeometry.ts`, + 2 tests), interactive pin picking, hover highlights, and cable rendering in `CirkuViewport.vue` and `SceneRig.vue`.
    - `packages/project-api`: extended `update_wire` + round-trip undo tests for `update_wire`, `write_file`, `register_device`, and `unregister_device` (`src/api.test.ts`, 22 tests).
    - `apps/desktop`: added `wireService.ts` (+ 3 tests), `WireInspector.vue`, `Nets` list in `ProjectSummary.vue`, custom SVG 2D Breadboard view (`Breadboard2DView.vue` + `breadboard2dLayout.ts` + 3 tests, ADR-013), and `3D · Breadboard · Split` view switcher in `TopBar.vue` and `ViewportContainer.vue` synced with 3D selection/wiring/live state.
  - **2.5 (Interactive parts & live inspection):**
    - `packages/sim-core/src/circuit/netSolver.ts` (+ 9 tests): added `pressedButtons` (tactile pair closing), `potRatios` -> `analogNetVoltages` divider solver, and `overvoltage_pin` diagnostic (`5 V wired into a 3.3 V pin`).
    - `packages/scene`: added `applyLedGlow`, `applyBoardLedStates`, `applyButtonCapState` (`ctrl_cap`), `applyPotKnobState` (`ctrl_knob`/`ctrl_screw`), live 3D press/drag interaction while locked, and 3D->2D floating pin badge projection.
    - `apps/desktop`: wired LED brightness, push button press/hold, potentiometer wiper slider/drag -> AVR `setPin`/`setAdc`, Part Inspector green `Live` badge + `Pins (Live)` readings, and floating pin badges (`D13 HIGH`).
  - **2.6 (Run controls & edit lock):** Top bar **Run** -> green `● Running` pill, **Pause**, **Stop**, **Step**, `MM:SS.mmm` sim clock, speed selector (`0.25×`–`4×`), auto-recompile on sketch changes, full edit lock while running/paused, and live status bar telemetry (`stores/simulation.ts`, + 6 tests including headless deterministic serial output and real `arduino-cli`-compiled button-controlled LED).
  - **2.7 (Serial monitor & Plotter):** `SerialMonitorPanel.vue` + `serialBuffer.ts` (+ 4 tests) with side-by-side layout when Code tab is open; `SerialPlotterPanel.vue` + `serialPlotter.ts` (+ 2 tests) for live numeric UART plotting with legend, Pause, Clear.
  - **2.8 (Monaco Code tab & `.hex` fallback):** `MonacoCodeEditor.vue` trimmed to **C++ and Python grammars only** (ADR-020, saving ~3 MB vs full Monaco), default Blink sketch, multi-board picker, compiler diagnostic markers + click-to-reveal from Problems, and `"Upload .hex…"` menu.
  - **2.9 (Electrical rule checks v1):** `ercService.ts` (+ 4 tests) syncs live circuit ERC diagnostics into Problems with count badge and `"Show"` action; blocking errors (`short_vcc_gnd`, `voltage_conflict`, `driver_conflict`, `overvoltage_pin`) block Run with an alert banner; warnings (`LED 1 has no resistor in series`, `led_overcurrent`) surface without blocking Run.
  - **2.10–2.11 (Local `arduino-cli` sidecar & Toolchain Manager):**
    - `apps/desktop/src-tauri/src/commands/compile.rs` (+ 6 Rust unit tests, 9 total in crate) & `lib.rs`: strict FQBN & core ID validation, `get_toolchain_status`, `ensure_avr_toolchain`, `compile_arduino_sketch` (SHA-256 build cache + GCC diagnostic parser), `list_installed_cores`, `install_board_core`, `update_board_core`, `remove_board_core`.
    - `apps/desktop/scripts/prefetch-toolchains.mjs`, `apps/desktop/toolchains.json`, `.github/workflows/ci.yml`: pins `arduino-cli` v1.6.0 + `arduino:avr@1.8.6` with 3-OS CI caching & prefetching (large sidecars/cores remain git-ignored).
    - `packages/ui/src/platform/*`: exposed all compiler/toolchain commands cleanly through `Platform` with stateful web/test mocks (zero direct Tauri `invoke` in Vue components, ADR-017).
    - `apps/desktop`: `compilerService.ts` (+ 4 tests), `toolchainService.ts` (+ 4 tests), `stores/compiler.ts`, first-launch AVR copy progress card, `CoreDownloadDialog.vue` (ESP32 ~300 MB / RP2040 ~220 MB prompt), and `SettingsDialog.vue` (**Settings → Compilers**, `File → Settings…` / `Ctrl+,`).
  - **Vault & Screenshots:** Recorded ADR-020 in [[Decisions]]; ticked 2.4–2.11 & Exit Gate in [[Implementation Phases]]; updated [[Project State]] and [[00 Home]]; captured & visually inspected `vault/06 Design/assets/phase-2-wiring.png` and `vault/06 Design/assets/phase-2-running.png`.
- **Left:** Open/merge PR for `phase-2/screens` into `main` and let GitHub Actions verify the macOS and Linux sidecar prefetch + unsigned installer builds (Windows verified locally). ESP32/RP2040 runtime emulators arrive in Phase 5 (Phase 2 provides core install/management + ERC). Next phase: Phase 3 (step 3.1 Part SDK v1).
- **Gotchas:**
  - `monaco-editor@0.58.0` `exports` exposes `./*.js` -> `./esm/vs/*.js` (not `.css`); import `monaco-editor/editor.js` + `languages/definitions/{cpp,python}/register.js` + lightweight editor contrib modules to trim ~3 MB while keeping `codicon.css` pulled in automatically by `editor.api.js`.
  - Keep `netSolver.ts` `led_no_resistor` severity as `'error'` for existing sim-core unit tests while mapping it to non-blocking `'warning'` in `ercService.ts` per [[Wiring and Running v1]].
- **Verify:** `npm run lint`, `npm run format:check`, `npm run typecheck` (all 9 workspaces), `npm test` (40 files, 184 tests passed), `npm run build:web` (trimmed Monaco C++/Python build clean in ~5.6 s), Rust `cargo check`, `cargo test` (9 tests passed), `cargo clippy --all-targets -- -D warnings` (0 warnings), offline Windows `arduino-cli` compilation of Blink and button-controlled LED sketches (`arduino:avr@1.8.6`), native Windows `npm run dev` (`cirku.exe` launches cleanly), and live `npm run dev:web` visual verification + both screenshots inspected (`phase-2-wiring.png`, `phase-2-running.png`).

---
## 2026-12-15 — Gemini 4 Neon (High) — Phase 2 simulation engine (steps 2.1, 2.2, 2.3)
- **Steps:** 2.1, 2.2, 2.3 done (pure engine, zero `.vue` files modified) on branch `phase-2/sim-engine`.
- **Changed:**
  - `packages/sim-core` (2.1 & 2.3):
    - Added `VirtualClock.reset()` (`src/clock.ts`) and `deriveSeed()` FNV-1a child seed derivation (`src/rng.ts`).
    - Added typed `SimEventBus` (`src/events.ts`) covering `pin:change`, `uart:tx`, `uart:rx`, `adc:read`, and `pwm:change`.
    - Added deterministic `SimScheduler` (`src/scheduler.ts`, + 5 tests in `src/scheduler.test.ts`) running registered devices and after-slice sync hooks in fixed `(priority, ASCII id)` order, supporting sync & async slices, `scheduleAt`, and deterministic `reset()`.
    - Added circuit net solver (`src/circuit/netSolver.ts`, + 7 tests in `src/circuit/netSolver.test.ts`) resolving wires, breadboard row strips & power rails, and `internal_pairs`; computing per-net digital levels (`high`, `low`, `pullup_high`, `floating`, `conflict`); evaluating Ohm's-law LED current/brightness/overcurrent through series resistors; and emitting typed diagnostics (`short_vcc_gnd`, `driver_conflict`, `voltage_conflict`, `led_no_resistor`, `led_overcurrent`, `invalid_pin`).
  - `packages/parts` (2.3 breadboard connectivity):
    - Extracted pure manifest types and breadboard hole helpers (`PartManifest`, `BreadboardConnectivity`, `resolveBreadboardHoleNet`, `isValidPartPin`) into `src/types.ts`, exported as `@cirku/parts/types` (zero Vite `import.meta.glob` globals).
    - Added top-level `"connectivity"` metadata (columns, `rowGroups: ["abcde", "fghij"]`, edge rails) to `breadboard_170/part.json`, `breadboard_400/part.json`, and `breadboard_830/part.json` (+ test in `src/index.test.ts`).
  - `packages/emulators` (2.2 & E2E):
    - Installed `avr8js@0.21.1` (MIT, 0 runtime deps) and `comlink@4.4.2` (Apache-2.0, 0 runtime deps) — both verified GPL-3.0 compatible.
    - Added strict IHEX8/32 parser & encoder (`src/intelHex.ts`), MCU hardware profiles (`src/avr/profiles.ts`) for **ATmega328P** (Uno/Nano/Pro Mini) and **ATmega2560** (Mega 2560: Ports A–L, USART0, 16-ch ADC, Timers 0–2; Timers 3–5 & USART1–3 deferred until needed), pure `AvrEmulator` (`src/avr/AvrEmulator.ts`), `SimScheduler` adapters (`src/avr/avrSimDevice.ts`), and Comlink Web Worker boundary (`src/worker/avrWorkerApi.ts`, `src/worker/avr.worker.ts` exported as `@cirku/emulators/avr-worker`, `src/worker/avrWorkerClient.ts`).
    - Committed prebuilt Intel HEX fixtures (`src/fixtures/blink-atmega328p.hex`, `src/fixtures/serial-hello-atmega328p.hex`, and `src/fixtures/index.ts`). **Provenance:** 100% original hand-assembled ATmega328P AVR machine code authored directly for Cirku (GPL-3.0-only) against the Microchip AVR Instruction Set Manual (DS40002198), with full word-by-word disassembly in comments; no third-party binaries.
    - Added 12 unit tests (`src/avr.test.ts`, including Blink ~1 Hz, Serial `"hello\n"`, UART RX echo, GPIO `setPin`, ADC `setAdc`, Timer0 Fast PWM, ATmega2560 smoke test, Comlink RPC over Node `MessageChannel`, and determinism) and the headless Blink+LED end-to-end integration test (`src/integration.test.ts`).
  - Vault: recorded **ADR-018** (net solver in `packages/sim-core` + `@cirku/parts/types`) and **ADR-019** (emulator/worker separation & slice-returned events) in [[Decisions]]; ticked 2.1–2.3 in [[Implementation Phases]]; updated [[Project State]].
- **Left:** Merge `phase-2/sim-engine` into `main`, get Mico's approval on Phase 2 UI descriptions (`phase-2/ui-description`, ADR-015), then build 2.4–2.9 UI/wiring/behaviours/editor/ERC and 2.10–2.11 local `arduino-cli` compile. Optional follow-up for Mega 2560: add Timers 3–5 and USART1–3 configs if Mega sketches need them.
- **Gotchas:**
  - Breadboard `"connectivity"` is stored as a top-level key on `part.json` (not inside `"properties"`) so `PartInspector` does not display nested connectivity objects as property rows and `propertyMeta.test.ts` stays green.
  - `@cirku/sim-core` imports `@cirku/parts/types` (not `@cirku/parts`) to stay free of Vite's `import.meta.glob` and `vite/client` globals; `avr.worker.ts` is kept out of `@cirku/emulators`'s barrel `src/index.ts` so importing `@cirku/emulators` in Node tests never triggers `Comlink.expose()` on global scope.
  - `package-lock.json` was resynced after adding workspace dependencies so GitHub Actions `npm ci` stays green.
- **Verify:** `npm run lint`, `npm run typecheck`, `npm test` (30 files, 140 tests passed), `npm run format:check`, `npm run build:web`, and `git diff origin/main -- '*.vue'` (empty).

---
## 2026-12-15 — Claude (Opus 5.5) — 50-part perf check (step 1.8, partial)
- **Steps:** 1.8 (partial: Windows only).
- **Changed:** `tools/perf/make-perf-project.mjs` + generated `apps/desktop/perf/fifty-parts.cirku`; results page [[Perf Check 50 Parts]]; screenshot `06 Design/assets/phase-1-perf-50-parts-windows.png`.
- **Result:** Windows 11 WebView2 158, release build, i5-12450H with Intel UHD: 144 fps (screen limit) with 50 parts.
- **Left:** macOS (WKWebView) and Linux (WebKitGTK) runs; need those machines. `.cirku` double-click from installers (1.6).
- **Verify:** `node tools/perf/make-perf-project.mjs`, `npm run build -- --no-bundle`, open the file, read the status-bar fps.

## 2026-12-15 — Gemini 4 Neon (High) — Part Inspector v1 (step 1.7)
- **Steps:** 1.7 done on branch `phase-1/inspector-edit`.
- **Changed:**
  - `packages/parts`: added `src/propertyMeta.ts` (+ 6 unit tests in `propertyMeta.test.ts`), covering every property key across all 79 `part.json` manifests with human labels, units, storage scale factors, choices, booleans, 6 LED color swatches (`red`, `green`, `blue`, `yellow`, `white`, `orange`), read-only facts, shape-mismatch auto-demotion (e.g. RGB LED `{ r, g, b }` `forward_voltage`, array `range_m`, non-NPN/PNP `type` values), and unknown-key read-only fallback.
  - `packages/project-api`: added undoable `duplicate_part` command in `src/commands/parts.ts` (clones `properties` and `pinLabels`, offsets +2 cm along X by default, inverse `remove_part`), registered in `src/registry.ts`, and added round-trip + undo tests in `src/api.test.ts`.
  - `packages/scene`: added `quaternionToYawDeg` / `yawDegToQuaternion` in `src/placementMath.ts` (+ test), `applyLedLensTint` + `createPinHighlightMarker` in `src/partVisuals.ts` (+ 2 tests in `partVisuals.test.ts`), and wired `ledColor` per-instance material tinting and `highlightedPin` 3D pin marker in `CirkuViewport.vue` and `SceneRig.vue` with full material/geometry disposal on unmount/reload/remove. No `.glb` or `.blend` files were modified.
  - `apps/desktop`: added pure SI unit/prefix parser & formatter in `src/services/propertyUnits.ts` (+ 5 test suites in `propertyUnits.test.ts`), `generateDuplicatePartName` / `createDuplicatePartPayload` in `src/services/partPlacement.ts` (+ 2 tests), exposed `properties` on `CatalogPartItem` (`types/parts.ts`, `services/partsCatalog.ts`), added `hoveredPin` state in `types/layout.ts` & `stores/editor.ts`, added shadcn-vue `Switch` (`components/ui/switch/`) and `Select` (`components/ui/select/`), built `PartPropertiesSection.vue`, `PartPinsSection.vue`, updated `PartInspector.vue` (+ 10 tests in `PartInspector.test.ts`), wired `ledColor` and `highlightedPin` in `ViewportContainer.vue`, and added `Ctrl+D` / `Cmd+D` duplicate shortcut in `useEditorShortcuts.ts`.
  - Vault: ticked 1.7 in [[Implementation Phases]], updated [[Project State]] and [[00 Home]], and saved visually verified LED screenshot to `vault/06 Design/assets/phase-1-part-inspector.png`.
- **Implementation notes (requested in handoff):**
  - **Read-only property keys (78 keys):** `address`, `bluetooth`, `builtin_led`, `cells`, `clock_hz`, `colon`, `cols`, `contact_a`, `cpu`, `current_a`, `curve`, `digits`, `driver`, `drop_v`, `dropout_v`, `efficiency`, `fail`, `family`, `flash_mb`, `flow_l_per_h`, `gear_ratio`, `gpio_header`, `heater_v`, `height`, `holes`, `humidity_range`, `i2c_address`, `i_max_a`, `ic_max_a`, `interface`, `internal_pairs`, `iout_max_a`, `keys`, `layout`, `lift_m`, `logic_v`, `max_current_a`, `mcu`, `model`, `os`, `outputs`, `package`, `pcie`, `pin_numbers`, `pitch_mm`, `pixels`, `positions`, `protocol`, `protocols`, `ram_gb`, `rating`, `rows`, `rpm`, `rpm_no_load`, `runtimes`, `soc`, `speed_s_per_60deg`, `stall_a`, `stroke_mm`, `switch_pairs`, `temp_range`, `uid`, `usb2`, `usb3`, `v_empty`, `v_full`, `vcc_range`, `vce_max`, `vds_max`, `vin_max`, `vin_min`, `vin_range`, `voltage_max`, `vout_range`, `vs_range`, `wheel_d_mm`, `width`, `wifi` — plus always-shown `Pin count` and `Fidelity` facts at the end, shape-mismatched values (`forward_voltage` object on RGB LEDs, `range_m` array on IR obstacle, non-NPN/PNP `type`), and any unknown keys. Note: `max_current_ma` on LEDs (`led_3mm`, `led_5mm`) is kept editable as a number field with `mA` unit because [[Part Inspector v1]] explicitly cites `"20 mA"` as a number field example; `max_current_a` on diodes is read-only.
  - **LED lens material/mesh matched:** Material name `M_LED_Lens` (with fallback mesh name `lens`) on `basic/led_3mm` and `basic/led_5mm`. Cloned once per placed instance (never mutating the shared cached GLB template material) and disposed when the part is removed, reloaded, or the viewport unmounts.
  - **Pin hover highlight:** All 677 pins across all 76 pinned part GLBs contain exact `pin_<pinId>` empty nodes in the GLB scene graph. Hovering or focusing a pin row in `PartPinsSection` sets `editorStore.hoveredPin` and positions a high-contrast orange/white marker (`createPinHighlightMarker`, `depthTest: false`) at `pin_<pinId>`'s exact world position; if a model has no matching `pin_<pinId>` node, nothing is highlighted (positions are never invented).
- **Left:** Merge `phase-1/inspector-edit` into `main`, then run **1.8** (50-part 60 fps perf check) and verify `.cirku` installer double-click (1.6) to close Phase 1.
- **Gotchas:**
  - Reka UI `<SelectValue />` renders blank until the portaled `<SelectContent>` opens unless explicit fallback slot text is passed (`<SelectValue>{{ selectedChoiceLabel(row) }}</SelectValue>`).
  - Avoid negative horizontal margin (`-mx-1.5`) on list items inside an `overflow-y-auto` container — it triggers an unwanted horizontal scrollbar in the inspector; use `overflow-x-hidden overflow-y-auto` with inner padding instead.
- **Verify:** `npm run lint`, `npm run typecheck`, `npm test` (26 files, 114 tests), `npm run format:check`, `npm run build:web`, `npm run dev:web` (headless Chrome live check: placed Uno, Breadboard, LED 1, duplicated to LED 2, tinted Blue, edited Forward voltage `3.2 V`, Rotation `90°`, Anode label `"Status LED out"`, hovered Anode pin highlight — 138 fps, zero console/page errors), and native `npm run dev` on Windows 11 (verified `cirku.exe` window launches cleanly). Screenshot: `vault/06 Design/assets/phase-1-part-inspector.png`.

## 2026-12-15 — Claude (Opus 5.5) — silver ports and chips on the part models
- **Steps:** none from the phase plan (asset fix). Mico: ports and chips on the controllers look black; make them silver like the real boards.
- **Changed:** cause was metallic 1.0 materials under the app light rig (ambient + hemisphere + key light, no environment map), which renders them near-black. Library metals (`M_Metal_Steel/Tin/Gold/Brass`) now metallic 0.4 with lighter base colours; textured metal lids (Wi-Fi shields, Pico W can, Pi SoC, sensor meshes) 0.4 too; `M_Aluminium` 0.3. Rebuilt and re-exported all 82 models, thumbnails and `materials.blend` on branch `assets/silver-metals`. Convention added to `tools/blender/README.md`.
- **Left:** Mico to check in the app. Black epoxy IC packages (RP2040, ATmega, RAM) stay black as on real boards. Optional app-side improvement: add an environment map (e.g. three.js RoomEnvironment) to the scene for real reflections.
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 82 `"ok": true`, exit 0; load a board in the app, its USB/Ethernet ports and module shields are silver.

---
## 2026-12-15 — Gemini 4 Neon (High) — Save and Open v1 (step 1.6, partial)
- **Steps:** 1.6 (partial — installer OS double-click file association left to verify from CI installers) on branch `phase-1/save-open`.
- **Changed:**
  - `apps/desktop/src-tauri`: added `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-opener`, and desktop-only `tauri-plugin-single-instance` (`Cargo.toml` / `Cargo.lock`); added `.cirku` `fileAssociations` in `tauri.conf.json`; narrowed `capabilities/default.json` to `core:window:allow-set-title/close/destroy`, `dialog:allow-open/save`, and `fs` scoped to `$APPDATA/recent-files.json`, `$APPDATA/recovery/**`, and `$DOCUMENT/Cirku/**`; added `src/commands/project_files.rs` (`take_pending_open_files`, `check_recent_files`, `reveal_project_file`, plus 3 Rust unit tests) and wired startup CLI args, `tauri-plugin-single-instance` forwarding, and `#[cfg(target_os = "macos")]` `RunEvent::Opened` in `src/lib.rs`.
  - `packages/project-api`: extended `load(project, { dirty?: boolean })` so crash-recovery restore opens with `isDirty = true` while clearing undo/redo history (+ unit test).
  - `packages/ui`: added `@tauri-apps/plugin-dialog` and `@tauri-apps/plugin-fs` to `package.json`; expanded `Platform` (`desktop.ts` + `mock.ts`) with dialog, project file I/O, `$APPDATA` helpers, `checkRecentFiles`, `revealInFolder`, `setWindowTitle`, `onCloseRequested`, `closeWindow`, `takePendingOpenFiles`, and `onOpenFile`.
  - `apps/desktop`: added `types/projectFile.ts`, `services/projectFileService.ts` (+ 7 tests), `stores/projectFiles.ts` (+ 6 tests), `composables/useProjectFileSession.ts`, shadcn-vue `components/ui/dropdown-menu/*`, `components/layout/FileMenu.vue` (+ 2 tests), `components/layout/ProjectFileDialogs.vue` (unsaved prompt, newer/damaged `.cirku` errors, missing-recent removal, crash recovery), and updated `TopBar.vue` (+ updated `TopBar.test.ts`), `EditorShell.vue`, `stores/project.ts`, and `composables/useEditorShortcuts.ts` (`Ctrl/Cmd+N/O/S/Shift+S/Q`).
  - Vault: updated [[Implementation Phases]] (1.6 partial note), [[Project State]], [[00 Home]], and saved verified File menu screenshot to `vault/06 Design/assets/phase-1-save-open.png`.
- **Left:** Verify OS Explorer/Finder double-click `.cirku` file association using the CI-built installers on Windows, macOS (`RunEvent::Opened`), and Linux (not installed system-wide locally), then tick 1.6 and start 1.7.
- **Gotchas:**
  - `tauri-plugin-fs` runtime dialog scopes are in-memory and reset across restarts; `check_recent_files` in Rust reads `$APPDATA/recent-files.json` directly (never trusting arbitrary paths from JS), verifies `.cirku` extensions, checks existence, and calls `app.fs_scope().allow_file(&path)` for existing recent files so Open Recent and subsequent `Ctrl+S` work across restarts without widening `capabilities/default.json`.
  - `tauri::RunEvent::Opened` only exists on macOS/iOS in Tauri 2; guard it with `#[cfg(target_os = "macos")]` and silence unused vars on non-macOS so Windows/Linux CI stays `-D warnings` clean.
  - `desktop.ts` calls `event.preventDefault()` synchronously inside `onCloseRequested`, awaits the async Vue unsaved-changes dialog, and calls `win.destroy()` only if confirmed — avoiding Tauri's close-race and preventing `onCloseRequested` re-entry loops.
- **Verify:** `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test` (23 files, 89 tests), `npm run build:web`, `cargo check`, `cargo test` (3 tests), `cargo clippy --all-targets -- -D warnings`, `npm run dev:web` (verified File menu, Open recent, Save, Unsaved prompt), and `npm run dev` on Windows 11 (verified native `cirku.exe` window title sync, single-instance CLI `.cirku` open, and `$APPDATA/recent-files.json` write). Screenshot: `vault/06 Design/assets/phase-1-save-open.png`.

---
## 2026-12-15 — Gemini 4 Neon (High) — Part Placement v1 (step 1.4)
- **Steps:** 1.4 done on branch `phase-1/place-parts` (based on `origin/phase-1/place-parts`).
- **Changed:**
  - `packages/parts`: exported `partModels` and `getPartModelUrl(id)` via `import.meta.glob('./*/*/model.glb', { eager: true, query: '?url', import: 'default' })` (+ unit test); added `assetsInclude: ['**/*.glb']` in `apps/desktop/vite.config.ts`.
  - `packages/scene`: added `placementMath.ts` (+ 9 unit tests for 5 mm grid snap, 15°/90° rotation snap, floor clamping `y >= 0`, upward-surface hit selection, ghost-to-transform quaternions, transform equality), `modelCache.ts` (`GLTFLoader` caching sharing geometries/materials across instances), `partVisuals.ts` (light-grey loading stand-in, red-outlined error stand-in, orange/grey selection & hover bounding outlines, orange dashed landing footprint), and upgraded `SceneRig.vue` + `CirkuViewport.vue` with real GLB rendering, surface-snapping placement ghost, `TransformControls` Move/Rotate handles (clean 3-arrow `+X/+Y/+Z` handle with `minY = 0`), direct surface-slide dragging in Move mode, and `resolveCenterDropPosition()` for double-click drop.
  - `apps/desktop`: added `services/partPlacement.ts` (+ unit tests for sequential naming `"LED 1"`/`"LED 2"` and `add_part` payloads), `composables/usePartDrag.ts` (pointer-based drag with 5 px threshold + Shift tracking), `components/inspector/PlacingInspector.vue` (+ test), and updated `PartCard.vue` (orange drag outline, double-click drop, readable `"Raspberry Pi 4 B compatible"` / `"Raspberry Pi 5 compatible"` display names via `partsCatalog.ts`), `InspectorPanel.vue`, `PartInspector.vue` (live cm updates during drag + Y >= 0 clamp), `ViewportContainer.vue` (cursor tooltip, quick-place, `move_part` on drag end), `ViewportToolbar.vue` (enabled Move & Rotate tools), `BottomPanel.vue` (Problems tab lists `"Model for <part> could not load"`), `EditorShell.vue` (prunes stale problems), `stores/editor.ts` (+ test), and `composables/useEditorShortcuts.ts` (`V`/`G`/`R`/`F`/`Delete`/`Esc`).
  - Vault: ticked 1.4 in [[Implementation Phases]], updated [[Project State]] and [[00 Home]], saved verified screenshot to `vault/06 Design/assets/phase-1-part-placement.png`.
- **Left:** Review and merge `phase-1/place-parts` into `main`, then implement 1.6 (local `.cirku` save/open + autosave), 1.7 (inspector property editor & custom pin labels), and 1.8 (50-part 60 fps perf check across OSes).
- **Gotchas:**
  - Keep `placingLandingPose` in its own `shallowRef` separate from `placing` in `editorStore`; storing `landingPose` inside `placing` caused a Vue recursive update loop when `SceneRig` emitted `placingPoseChange` in response to `props.placing`.
  - Disable `transformControls.enabled` while direct surface-sliding a part in Move mode so `TransformControls` and `surfaceSlide` cannot both fire on the same drag and emit two `move_part` undo steps.
  - Three.js 0.187 `TransformControls` includes negative-axis translate arrowheads (`-0.5`), causing a downward green `-Y` cone to poke through the floor when `minY = 0`; `SceneRig.vue` trims negative-side translate arrowheads and hides the plane squares for a clean 3-arrow handle matching `01-editor-idle.png`.
  - Parts use seating-plane origins (`y = 0`, ADR-006), so through-hole parts (LEDs, DHT22) naturally seat their bodies flush on top of breadboards (`y = 0.85 cm`) with leads entering the board; surface raycasting filters `worldNormal.y >= 0.35` so parts never stick to vertical side walls.
- **Verify:** `npm test` (20 files, 72 tests), `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build:web`, `npm run dev:web` (21 placed parts sustained **144 fps** with zero console errors), `npm run dev` (native `cirku.exe` on Windows 11). Screenshot: `vault/06 Design/assets/phase-1-part-placement.png`.

---
## 2026-12-15 — Gemini 4 Neon (High) — Editor Shell v1 & 3D Viewport (steps 1.2, 1.3)
- **Steps:** 1.2 and 1.3 done on branch `phase-1/editor-shell` (based on `origin/phase-1/editor`).
- **Changed:**
  - `apps/desktop`: initialized `shadcn-vue` (Reka UI + `@lucide/vue`) with `components/ui/` primitives (`button`, `input`, `tooltip`, `separator`, `dialog`, `badge`, `scroll-area`), Cirku light design tokens in `src/style.css`, and offline `@fontsource-variable/inter` + `@fontsource-variable/jetbrains-mono` fonts (compatible with Tauri CSP).
  - ADR-017 folder layout in `apps/desktop/src/`: `types/` (`layout.ts`, `parts.ts`, `diagnostics.ts`), `services/` (`layoutStorage.ts`, `partsCatalog.ts`, `units.ts`, `diagnosticsService.ts` + Vitest tests), `stores/editor.ts` (+ test), `composables/` (`useEditorShortcuts.ts`, `useResizablePane.ts`), and `components/` (`layout/`, `parts/`, `scene/`, `inspector/` + `TopBar.test.ts` and `PartInspector.test.ts`).
  - `packages/parts`: exported `partThumbnails` and `getPartThumbnail(id)` via `import.meta.glob` (+ test).
  - `packages/project-format`: added `'front'` to `cameraPresetSchema` and exported `CameraPreset` / `CameraState` (+ round-trip test).
  - `packages/project-api` & `apps/desktop/src/stores/project.ts`: added `setCamera(camera)` (updates `scene.camera` without polluting undo history or dirty state) and revision-based `isDirty` / `markSaved()` tracking (+ tests).
  - `packages/scene`: added `CirkuViewport.vue`, `SceneRig.vue`, `gridMaterial.ts` (anti-aliased distance-faded 1 cm / 10 cm metric shader grid), and `camera.ts` (+ unit tests) with shadows, `OrbitControls` (left-drag orbit, right-drag pan, scroll zoom, `F` focus, `H` home), 300 ms animated Perspective/Top/Front presets, FPS reporting, and synchronous `ResizeObserver` sizing.
  - Vault: ticked 1.2 and 1.3 in [[Implementation Phases]], updated [[Project State]], saved verified screenshot to `vault/06 Design/assets/phase-1-editor-shell.png`.
- **Left:** Merge `phase-1/editor-shell` into `phase-1/editor`, then implement 1.4 (GLB loading, drag-to-place, Move/Rotate transform gizmo, Rapier snapping), 1.6 (local `.cirku` save/open + autosave), 1.7 (inspector properties & pin labels), and 1.8 (50-part 60 fps perf check).
- **Gotchas:**
  - `shadcn-vue init` injects a Google Fonts `@import url(...)` which Tauri's strict CSP blocks; replaced with local `@fontsource-variable/*` imports in `main.ts`.
  - TypeScript 6 deprecates `baseUrl` (`TS5101`); `apps/desktop/tsconfig.json` uses `paths` without `baseUrl`.
  - TresJS v5's internal `useElementSize` is debounced (10 ms), which caused a brief canvas gap on panel resize and headless screenshot capture; `SceneRig.vue` attaches a synchronous `ResizeObserver` on the canvas parent to keep `renderer.setSize` and `camera.aspect` flush edge-to-edge.
  - Fixed the Phase 0 first-frame camera tilt issue by explicitly applying `camera.position`, `controls.target`, and `controls.update()` on mount in `SceneRig.vue`.
- **Verify:** `npm test` (17 files, 55 tests), `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build:web`, `npm run dev:web`, and `npm run dev` (launches native `cirku.exe` on Windows 11). Screenshot: `vault/06 Design/assets/phase-1-editor-shell.png`.

---
## 2026-12-15 — Claude (Opus 5.5) — Phase 1 start: file format, Project API
- **Steps:** 1.1 and 1.5 done; 1.2/1.3 described in [[Editor Shell v1]], waiting for approval (ADR-015).
- **Changed:** `packages/project-format` (zod 4 schema v1, `createEmptyProject({id, now})`, `migrate`, `parseProject`, `serializeProject`), `packages/project-api` (`defineCommand`, `registry`, `createProjectApi` with undo/redo; commands rename_project, add_part, remove_part, restore_part, move_part, rename_part, set_part_property, set_pin_label, add_wire, remove_wire), desktop Pinia store now runs commands. Branch `phase-1/editor` rebased on `main` after PR #1 merged.
- **Left:** Mico's approval of [[Editor Shell v1]], then 1.2–1.4, 1.6–1.8.
- **Gotchas:** `createEmptyProject` takes `id` and `now` so tests and sim stay deterministic; commands are pure and return an inverse invocation (serialisable, so MCP/AI undo works the same). Ids are chosen by the caller. `structuredClone` is not in the packages' TS lib (no DOM); use JSON copies in tests.
- **Verify:** `npm test` (30 tests), `npm run typecheck`, `npm run lint`.

---
## 2026-12-15 — Claude (Opus 5.5) — Phase 0 scaffold
- **Steps:** 0.2, 0.5 done; 0.1, 0.3, 0.4, 0.6, 0.7 partial (notes in [[Implementation Phases]]). Mico chose npm over pnpm (ADR-011).
- **Changed:** git repo (branch `phase-0/groundwork`), root `package.json` workspaces, `tsconfig.base.json`, `eslint.config.js` (blocks Vue/DOM/`Math.random`/`Date.now` in sim-core), `vitest.config.ts` (projects), `.gitattributes` (LFS: `*.blend`, `*.glb`, PNGs in assets-src, parts and vault design assets), `apps/desktop` + `src-tauri`, `packages/*`, `supabase/`, `.github/workflows/ci.yml`, `README.md`; vault: ADR-011, pnpm → npm in `AGENTS.md`, [[Tech Stack]], [[Architecture]], [[bundle-arduino-toolchain]], [[3D Assets Wave 0]]; licence note in [[Open Questions]].
- **Later:** Rust installed via winget (rustup); `npm run dev` opens the window on Windows (0.4 done). Supabase client reads `VITE_SUPABASE_PUBLISHABLE_KEY` (legacy anon still accepted, `sb_secret_` refused); skill [[connect-supabase]].
- **Later still:** Supabase linked; `.env` moved to the repo root (`envDir: '../..'` in `apps/desktop/vite.config.ts`, `.env.example` at root); key checked against `/auth/v1/settings` (200; `/rest/v1/` root gives 401 with a publishable key, which is normal). 0.8 → ADR-012/013. 0.9 webview check panel (WebGL 2, worker, Rapier WASM pass on WebView2; no SharedArrayBuffer).
- **Licence:** Mico chose GPL-3.0; `LICENSE` replaced with the gnu.org text, `license: GPL-3.0-only` in all manifests, README, ADR-014.
- **Known issue:** in the release build the test scene camera starts almost level with the grid (dev build looks down at it); likely OrbitControls vs camera position on first frame. Fix when the real camera presets land in 1.3.
- **Left:** CI green (PR not opened yet); 0.9 on macOS/Linux; GitHub branch protection and secret scanning; Supabase cloud project + Docker; 0.8, 0.9.
- **Gotchas:** Vite 8 refuses a second dev server for the same project (command lock): stop any old `vite` before `npm run dev`. The GitHub repo uses SHA-256 objects (`git init --object-format=sha256`); Git LFS 3.8 works with it. TypeScript is pinned to ~6.0 because typescript-eslint does not support TS 7 yet. Supabase CLI 3.x writes `supabase/config.jsonc`. Vite 8 (rolldown) needs no `esbuild` minify option. Tauri icons are generated from `src-tauri/icons/app-icon.svg` with `npx tauri icon` and kept out of LFS so CI builds without LFS.
- **Verify:** `npm ci && npm test && npm run lint && npm run typecheck && npm run build:web`; `npm run dev:web` shows the test scene at http://localhost:1420.

---
## 2026-12-15 — Claude (Opus 5.5) — open source decision
- **Changed:** [[Decisions]] ADR-010 (open source, public GitHub repo); [[Open Questions]] 2 is now only the licence choice; code-signing item names SignPath Foundation (Windows, free for open source) and the paid Apple account; step 0.1 (public repo, secret scanning, LICENSE, README) and 7.6 in [[Implementation Phases]]; "Open source" section in [[Product Plan]]; removed a personal local path from [[save-output-to-vault]] since the vault will be public.
- **Left:** Mico picks a licence and gives the go-ahead to create the repo (step 0.1).
- **Verify:** links resolve in Obsidian.

---
## 2026-12-15 — Claude (Opus 5.5) — bundle the AVR compiler
- **Steps:** prepares 2.10, 2.11, 7.8. Mico chose to bundle the compiler files ("I think I will do that, but how?").
- **Changed:** [[Decisions]] ADR-009; new skill [[bundle-arduino-toolchain]] (pinned versions file, build-time prefetch script, `externalBin` + `resources` config, first-launch copy to app data, runtime `--config-file`, CI matrix, gotchas) with a row in [[Skills Index]]; steps 2.10, 2.11, 7.8 in [[Implementation Phases]]; [[Architecture]], [[Tech Stack]], [[Product Plan]], [[Open Questions]].
- **Left:** code signing is still undecided ([[Open Questions]]). The script itself gets written in step 2.10 once the repo exists.
- **Gotchas:** bundled resources are read-only on all three OSes, so the core is copied to app data before arduino-cli uses it. macOS notarization needs the avr-gcc binaries signed too.
- **Verify:** read [[bundle-arduino-toolchain]]; links resolve in Obsidian.

---
## 2026-12-15 — Claude (Opus 5.5) — plan switched to desktop-only
- **Steps:** none from the phase plan (plan change). Mico decided no web version, same stack ("update the plan, but we will still use the same stack").
- **Changed:** [[Decisions]] ADR-008 (desktop-only, local compile, local MCP); ADR-007 (Linux boards, written by the wave 5 session) set to accepted and amended for desktop-only; ADR-003 superseded. [[Architecture]] and the phases now point to [[Linux Board Simulation]] for the Pi design. Rewrote [[Product Plan]], [[Tech Stack]], [[Architecture]], [[Implementation Phases]] (new steps 0.9, 2.10, 2.11, 4.6 landing page, 5.8–5.11, 7.8; 4.6/4.7 compile service and 6.5 remote MCP replaced). [[ERD]] + `cirku.dbml`: removed `compile_jobs`, `compile_artifacts`, `compile_status`, asset kind `build`, `builds` bucket; added `custom_parts`. Also [[Open Questions]], [[3D Asset Plan]] (wave 5 row and Pi note), `AGENTS.md`, [[tauri-command]] (mock instead of web fallback), [[Glossary]], [[00 Home]], [[Project State]].
- **Left:** Mico to review. [[Linux Board Simulation]] body still says Tier 1 is "web + desktop"; a banner at its top notes the desktop-only change. [[Market Analysis]] recommendation 4 (web-first) is now overruled; left unedited as research.
- **Gotchas:** two sessions edited the vault at once and both wrote an ADR-007; resolved by keeping the Linux-board one as ADR-007 and numbering desktop-only ADR-008. arduino-cli and QEMU are GPL: run as sidecars only. `tauri-driver` e2e doesn't cover macOS.
- **Verify:** `cirku.dbml` parses with `@dbml/core` (`dbmlv2` parser): 17 tables, 25 refs. Links resolve in Obsidian.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 5 + Linux-board approach
- **Steps:** none from the phase plan; wave 5 of [[3D Asset Plan]]. Mico approved wave 4 and said Cirku must simulate Linux boards, asking for the approach.
- **Changed:** `pi4b` and `pi5` boards (82 models total) in new `boards/pi.py`; report [[3D Assets Wave 5]]. Proposal [[Linux Board Simulation]] and ADR-007 (proposed): Tier 1 Python-on-Pi (Pyodide + gpiozero/RPi.GPIO/smbus2/spidev/paho shims) in Phase 5, Tier 2 QEMU aarch64 virt VM with a gpio-sim bridge in Phase 8. Links in [[00 Home]]; wave 4 note marked reviewed.
- **Left:** Mico to approve ADR-007 and review the Pi boards. If approved, add Tier 1 to Phase 5 and Tier 2 to Phase 8 in [[Implementation Phases]]. New pin type `ethernet` for the Part SDK schema.
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 82 `"ok": true` lines, exit 0.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 4
- **Steps:** none from the phase plan (prepares Phase 7 templates); wave 4 of [[3D Asset Plan]]. Mico approved wave 3 ("good, next").
- **Changed:** 25 parts, all validated (80 models total): LCD 1602 (bare + PCF8574 I2C), 7-segment 1-digit + TM1637 4-digit, 4x4 keypad, TTP223, slide/toggle/DIP switches, 21-key IR remote, RC522 + card + fob, IR obstacle, VS1838B receiver, MQ-135, 130 motor, TT motor + wheel, L298N, 12 V solenoid lock, MB102, LM2596, 9 V, 2xAA, 18650. New files `char_displays.py`, `inputs.py`, `sensors_more.py`, `motors.py`, `power.py`; `decal(uv_rect=…, facing="-z")`; `module.py` helpers `header_down_y`, `screw_terminal`, `wire_leads`, `pin_meta`; 5 new materials. Report: [[3D Assets Wave 4]]; link in [[00 Home]]. Wave 3 note marked reviewed.
- **Left:** Mico to review wave 4. The 40-part list is complete; Pi 4/5 (wave 5) waits on the Phase 8 decision. Part SDK schema (3.1) must add pin types `spi`/`pwm`, sense kinds `rfid`/`ir_reflect`/`ir_rx`/`ir_tx`/`gas`, classes `tag`/`driver`/`power`.
- **Gotchas:** `decal(facing="-z")` mirrors the layout x axis (layout +x lands on model -x). MB102 pins use `breadboard.RAIL_Y`; change both together.
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 80 `"ok": true` lines, exit 0.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 3
- **Steps:** none from the phase plan (prepares Phase 5); wave 3 of [[3D Asset Plan]]. Mico approved wave 2 ("good, next").
- **Changed:** 8 boards, all validated (55 models total): ESP32 DevKit V1 (30-pin), ESP8266 dev board (NodeMCU v2 style), ESP-01, Pico, Pico W, Nano, Pro Mini 5 V, Mega 2560. New `boards/devboards.py` (`Board` helper: pin rows + labels, unique ids, USB, buttons, LEDs, Wi-Fi module with antenna) and `boards/mega.py`. Report: [[3D Assets Wave 3]]; link in [[00 Home]].
- **Left:** Mico to review wave 3. Check the Mega extra headers and ESP-01 pin order against drawings. Next is wave 4 (LCD 16x2 + I2C backpack, RC522 + card/tag, TTP223, IR obstacle, IR receiver + remote, MQ-135, DC motor, L298N, solenoid lock, MB102 PSU, 9 V battery, LM2596, keypad, 7-segment, switches, batteries) with `module.py`.
- **Gotchas:** duplicate pin labels (GND, 3V3) become `GND_1`, `GND_2` in board order across all rows; `label` keeps the printed name.
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 55 `"ok": true` lines, exit 0.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 2
- **Steps:** none from the phase plan (prepares Phase 3.2–3.3); wave 2 of [[3D Asset Plan]]. Mico approved wave 1 ("good, next").
- **Changed:** 19 new models, all validated (47 total): DHT11, DHT22, LDR, LDR module, PIR, HC-SR04, soil probe + module, relay, SG90-style servo, active/passive buzzers, pump, 40 mm fan, 0.96" OLED, NeoPixel single/stick/ring/strip. New `module.py` (module_pcb family), `sensors.py`, `actuators.py`, `displays.py`; `decal(facing="+z")`; `Layout.render` caps the longer side. Report: [[3D Assets Wave 2]]; link in [[00 Home]].
- **Left:** Mico to review wave 2. Next is wave 3 (network boards: ESP32 DevKit, NodeMCU, ESP-01, Pico/Pico W, Nano, Mega, Pro Mini), which reuses `module.py` + the Uno approach. Add `moisture` sense kind, `rgb` light channel and `terminal`/`passive`/`anchor` pin types to the Part SDK schema (3.1).
- **Gotchas:** `pcb()` takes the mask colour from the `Silk` object; pass the same mask to both or edges get the wrong colour. Tall textures used to exceed budget (validator caught it).
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 47 `"ok": true` lines, exit 0.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 1
- **Steps:** none from the phase plan (prepares Phase 2); wave 1 of [[3D Asset Plan]]. Mico approved the wave 0 look ("next").
- **Changed:** 19 new models, all validated: rotary pot + trimmer, RGB LED (CA/CC), 1N4007, 1N4148, Zener 5.1 V, 2N2222A, 2N2907A, TIP120, logic-level MOSFET, 7805, ceramic 100 nF, electrolytic 10/100/1000 µF, jumper ends (male, female, bent lead). New scripts `pot.py`, `to_package.py`, `capacitor.py`, `wire_end.py`; `build_rgb`, `build_diode`; `MeshBuilder.decal/wrap_uv`, `label_texture`. Report: [[3D Assets Wave 1]]; link in [[00 Home]].
- **Left:** Mico to review the wave 1 sheet. Then wave 2 (sensors and actuators: DHT11/22, LDR, PIR, HC-SR04, soil moisture, relay, SG90, buzzers, OLED, NeoPixel, pump/fan) which needs the `module_pcb` script first.
- **Gotchas:** wire ends are `asset_only` (no part.json). Label decals need a UV layer, created in bmesh by `decal()`.
- **Verify:** `blender -b --factory-startup -P tools/blender/build_family.py -- all` prints 28 `"ok": true` lines.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D assets wave 0
- **Steps:** none from the phase plan (prepares 1.4 and 1.8); wave 0 of [[3D Asset Plan]].
- **Changed:** new Blender pipeline in `tools/blender/` (materials library, pin header, LED, resistor, tact switch, breadboard and Uno-compatible generators, validator, GLB export, thumbnails, contact sheet, README). 9 models in `packages/parts/src/<category>/<id>/` (model.glb, thumbnail.png, part.json), sources in `assets-src/`. Report with previews: [[3D Assets Wave 0]]. [[Decisions]] ADR-006 (metres, `.blend` in repo with LFS, licence TBD). Build command added to [[blender-part-asset]]; link in [[00 Home]].
- **Left:** Mico to review the previews. Check the Uno layout against the official drawing; add bevels; jumper wire ends (Dupont M/F, bent lead); `gltf-transform` meshopt step once the pnpm workspace exists; add pin types `passive`/`anchor` to the Part SDK schema (3.1). Wave 1 next (pot, RGB LED, diodes, transistors, capacitors).
- **Gotchas:** Blender 5.3 at `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` runs headless with `-b --factory-startup` (5.1 is also installed; the MCP server uses the interactive one). `bmesh.ops.create_cone/uvsphere` sizes are scaled by the matrix, so pass mm sizes with the mm→m matrix, never both (the validator now flags degenerate faces). Texture-render cameras need `clip_start` below their 5 cm height. `ctrl_` `axis` is in Blender's frame.
- **Verify:** run the build command: it prints 9 `"ok": true` lines and exits 0; open a `model.glb` in https://gltf-viewer.donmccurdy.com/ and check `pin_` nodes and extras.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D asset plan update (Mico's feedback)
- **Changed:** [[3D Asset Plan]]: 40-part component list (section 0), buzzer active + passive confirmed, CRUMB-like jumper wire behaviour (section 3), section 7 custom components made by the user's AI. [[Decisions]] ADR-004 (no logos), ADR-005 (AI-made custom parts, local first, opt-in upload). New steps 3.9, 4.9, 6.8 in [[Implementation Phases]].
- **Left:** Mico to confirm the 40-part reading (31 + 9 must-haves) and decisions 1, 3, 4 in the plan's section 6.
- **Verify:** links resolve in Obsidian.

---
## 2026-12-15 — Claude (Opus 5.5) — 3D asset plan
- **Steps:** none from the phase plan (prepares 1.4 and 3.1–3.3).
- **Changed:** new [[3D Asset Plan]] (build waves tied to phases, modelling approach per family, GLB node/pin/control standard, poly budgets, parts to add) and skill [[blender-part-asset]]; rows in [[00 Home]] and [[Skills Index]]; one link line in [[add-part]].
- **Left:** Mico to confirm the 4 decisions in section 6 of the plan and the assumptions about ambiguous parts. Next: wave 0 (materials library, family scripts, validator/export, then LED, resistor, button, breadboard, Uno). Scripts go in the repo `tools/blender/` once it exists.
- **Gotchas:** Blender MCP server on Mico's PC works (Blender 5.1.2, interactive). KiCad 3D models are CC-BY-SA 4.0: shipping them needs attribution + same licence.
- **Verify:** open [[3D Asset Plan]] in Obsidian; links resolve.

---
## 2026-12-14 — Claude (Opus 5.5) — save-output-to-vault skill
- **Steps:** none from the phase plan.
- **Changed:** new skill [[save-output-to-vault]] (where each output goes, naming, frontmatter with `author`/`status`, linking, logging); row in [[Skills Index]]; rule added to `AGENTS.md`, [[Agent Guide]] placement table and [[end-session-handoff]] step 6; [[00 Home]] now links [[ERD]] and [[Market Analysis]]; both got `author`/`status: reviewed` (Mico said they look good). Orca bots Ken and Ethan copied the skill into their own skills and memory.
- **Left:** nothing.
- **Verify:** open [[00 Home]]; every output note is linked from it.

---
## 2026-12-14 — Claude (Opus 5.5) via Orca bot Ethan — ERD in DBML
- **Steps:** none from the phase plan.
- **Changed:** Mico wants every ERD in dbdiagram.io DBML. Ethan wrote `01 Plan/cirku.dbml`, switched [[ERD]] from Mermaid to DBML, added skill [[erd-dbml]] and its row in [[Skills Index]].
- **Left:** nothing; Mico to review.
- **Verify:** `cirku.dbml` parses with `@dbml/core` (checked by Claude: 18 tables, 28 refs); paste it into https://dbdiagram.io/d.

---
## 2026-12-14 — Claude (Opus 5.5) via Orca bots — market analysis and ERD
- **Steps:** none from the phase plan (research/design support for Phase 4 and [[Open Questions]]).
- **Changed:** Orca bot Ken wrote [[Market Analysis]]; Orca bot Ethan wrote [[ERD]] (base = the seven tables in [[Architecture]], extra tables kept under "Suggested additions").
- **Left:** Mico to review both. Market figures come from Ken's web research and were not re-checked by Claude; its sources are named by site, not full links.
- **Gotchas:** Orca bots are messaged from outside Orca with `orca agent send --id orca_session_id:<home chat id>` (from `orca bot chats --bot <name>`), run through Bash, not PowerShell 5.1, which breaks quoted text. `orca orchestration send` needs a live Orca terminal.
- **Verify:** open both files in Obsidian; the ERD's Mermaid block renders.

---
## 2026-12-14 — Claude (Opus 5.5) — vault setup
- **Steps:** none from the phase plan (pre-Phase 0 planning).
- **Changed:** created `AGENTS.md`, `CLAUDE.md`, and the whole `vault/` (plan, tech stack, architecture, phases, agent guide, skills, memory, templates).
- **Left:** everything from Phase 0.1.
- **Gotchas:** Obsidian vault is `vault/`, not the repo root, so `node_modules` won't be indexed. Add `vault/.obsidian/workspace*.json` to `.gitignore`.
- **Verify:** open `Cirku/vault` in Obsidian ("Open folder as vault"); `00 Home.md` links resolve.

## 2026-12-21 — Claude (Opus 5.5): Phase 9 plan with expansion boards
- Added steps 9.10–9.17 (mounting system, Arduino shields, W5100 Ethernet shield, ESP32/NodeMCU bases + ESP32-CAM-MB, Pi HATs, Blender wave 6, templates/AI skill, mounting UI) to [[Implementation Phases]]; ADR-089 accepted (Mico: "yup, goods"). 74HC595 moved into 9.9.
- Next: gate ICs 9.7–9.8 + 74HC595 (Joshua codes, Andrei tests), and a UI description for 9.5/9.9/9.17 for Mico's OK.

## 2026-12-22 — Claude (Opus 5.6): silent buzzers fixed
- **Changed:** branch `fix/silent-buzzer`, ADR-100 in [[Decisions]]. ESP32/ESP8266 `tone()`, `analogWrite()` and LEDC make real PWM; ESP32 DevKit and NodeMCU VIN gives 5 V on USB; buzzers sound behind a resistor or transistor, several at once.
- **Verify:** `npx vitest run apps/desktop/src/sim/buzzers.test.ts`. Mico heard it work in the app (2026-12-22).
- **Left:** nothing; the Raspberry Pi is in the next entry.

## 2026-12-22 — Claude (Opus 5.6): buzzer notes and PWM on the Raspberry Pi
- **Changed:** branch `feat/pi-buzzer-tones`, ADR-100 in [[Decisions]]. Real PWM in `RPi.GPIO` and gpiozero (`PWMLED` dims, fades and pulses), new `TonalBuzzer` and `gpiozero.tones`.
- **Verify:** `npx vitest run apps/desktop/src/sim/buzzers.test.ts`. Not heard in the app yet.
- **Left:** goes in v1.0.2 (Mico). Whether v1.0.2 also carries the custom controls (PR 103) is Mico's call; the version is not bumped yet.

## 2026-12-22 — Claude (Opus 5.6): v1.0.2 prepared
- **Changed:** version 1.0.2 on branch `release/v1.0.2`. Contents since v1.0.1: PR 103 (custom controls, onboard potentiometers; first planned as v1.1.0), PR 104 and PR 105 (buzzers, PWM).
- **Left:** merge, push tag `v1.0.2` on that merge commit (Mico's typed OK), publish the draft.
