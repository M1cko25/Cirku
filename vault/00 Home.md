---
tags: [home, index]
updated: 2026-12-16
---
# Cirku vault

Shared brain for Cirku, written so a human or **any AI agent** can pick up the work.
Root entry point for agents: `../AGENTS.md`.

## Start here
- [[Project State]] — current phase, done, next, blockers (read first, update last)
- [[Agent Guide]] — how agents work here and hand off
- [[Implementation Phases]] — the phased step list (Phase 10, website and manual, ADR-101; Phase 11, parts marketplace website, ADR-049)
- [[Linux Board Simulation]] — how Cirku runs Pi 4 / Pi 5 (Python-on-Pi now, full Linux VM later; proposed)

## 01 Plan
- [[Product Plan]] — vision, users, desktop-only platform, features, MVP
- [[Tech Stack]] — Tauri + Vue + Three.js (TresJS) + Supabase, desktop-only, local compile, with reasons
- [[Architecture]] — monorepo layout, local compile, simulation engine, Raspberry Pi levels, data model, local MCP
- [[Implementation Phases]] — Phase 0 to Phase 12 with concrete steps and exit gates
- [[Open Questions]] — decisions still waiting on Mico
- [[ERD]] — Supabase database ERD in DBML, schema as built in Phase 4 (source: `01 Plan/cirku.dbml`, view on dbdiagram.io)

## 02 Agents
- [[Agent Guide]] — rules, read order, coding conventions, handoff protocol

## 03 Skills
- [[Skills Index]] — reusable procedures (start session, handoff, save output to vault, ERD in DBML, add a part, add a Project API command, Supabase migration, Tauri command, Blender part asset)

## 04 Memory
- [[Project State]] — living status
- [[Decisions]] — decision log (ADRs)
- [[Handoff Log]] — one entry per agent session
- [[Glossary]] — Cirku terms

## 05 Research
- [[Competitors]] — Wokwi, Tinkercad, Packet Tracer, Proteus
- [[Market Analysis]] — market size, 13 competitors, users, pricing, recommendations (by Ken bot; figures unverified)
- [[Custom Chip Support]] — can users add chips Cirku cannot emulate (STM32, nRF52, RISC-V)? Yes, via a chip-plugin interface with Renode/WASM backends; ~5–7 person-weeks (by Ken bot, draft). Planned in Phase 12 (ADR-068, moved by ADR-086)
- [[Perf Check 50 Parts]] — step 1.8 frame-rate check: Windows passes (144 fps with 50 parts); macOS and Linux still to run. Step 3.10 world check: High 104/67 fps idle, but 23–35 fps while the simulation runs (CPU-bound main thread); UHD 620 not tested

## 06 Design
- [[Editor Shell v1]] — written UI description of the Phase 1 editor (layout, top bar, parts panel, 3D viewport, inspector); approved by Mico 2026-12-15, implemented in steps 1.2–1.3 (`06 Design/assets/phase-1-editor-shell.png`)
- [[Part Placement v1]] — UI description for step 1.4 (3D models, drag parts in, select, move/rotate handles); approved 2026-12-15, implemented in step 1.4 (`06 Design/assets/phase-1-part-placement.png`)
- [[Save and Open v1]] — UI description for step 1.6 (File menu, save/open .cirku, unsaved prompt, crash recovery); approved 2026-12-15, implemented in step 1.6 (`06 Design/assets/phase-1-save-open.png`)
- [[Part Inspector v1]] — UI description for step 1.7 (editable header, Rotation, Properties with SI units/swatches/reset/read-only facts, Pins with custom labels & 3D hover highlight, Duplicate & Delete); approved 2026-12-15, implemented in step 1.7 (`06 Design/assets/phase-1-part-inspector.png`)
- [[Wiring and Running v1]] — Phase 2 screens (wiring, 2D breadboard + Split, code editor, run controls, serial, plotter, electrical checks, local `arduino-cli` compile & compilers settings); approved 2026-12-15, implemented in steps 2.4–2.11 (`06 Design/assets/phase-2-wiring.png`, `06 Design/assets/phase-2-running.png`)
- [[World and Custom Parts v1]] — Phase 3 screens (World panel, walking person, model import and setup, custom part builder, low graphics option); approved 2026-12-16, implemented in steps 3.5–3.10 (`06 Design/assets/phase-3-world.png`, `06 Design/assets/phase-3-part-builder.png`)
- [[Bench Power Supply v1]] — adjustable bench supply part (0–30 V, 0–5 A, CV/CC), approved 2026-12-16, step 3.11
- [[Accounts and Cloud v1]] — Phase 4 screens: sign in, cloud save/sync, share links, custom part upload; approved 2026-12-16, implemented in steps 4.2–4.9 on `phase-4/cloud` (`06 Design/assets/phase-4-*.png`)
- [[Phase 9 UI v1]] — Phase 9 screens: gate chip inspector (built, section A), stacking boards and camera preview (not built); approved 2026-12-21; chip models: `06 Design/assets/ics-review-sheet.png`; shield models: `06 Design/assets/shields-review-sheet.png`; base boards, HATs and Ethernet shield: `06 Design/assets/boards-review-sheet.png`; camera models: `06 Design/assets/cameras-review-sheet.png`
- [[RFID Gas IR UI v1]] — RFID card tapping, gas level slider and obstacle sensor controls; approved 2026-12-22, built for v1.0.1 (ADR-098)
- [[Network and Dashboard v1]] — Phase 5 screens: Wi-Fi router, NETWORK panel, packet inspector, dashboard, faults, Pi terminal; approved 2026-12-17, implemented on `phase-5/screens` (`06 Design/assets/phase-5-*.png`, ADR-052)
- [[AI Assistant and MCP v1]] — Phase 6 screens: AI settings, assistant panel, Connect an AI (MCP); approved 2026-12-17
- [[Custom Controls v1]] — buttons, sliders and tap controls on user-built parts (v1.0.2), plus onboard potentiometers; approved 2026-12-22, built on `feat/custom-controls` (ADR-099, examples in `examples/custom-parts/`)
- [[Water Simulation v1]] — tanks, plant pots, taps, hoses, rain, leaks and seven water parts (v1.0.6); approved 2026-12-23, built on `feat/water-simulation` (ADR-104)
- [[Fire and Smoke Simulation v1]] — candles, fires, smoke, spreading fire, flame sensor and MQ-2 (v1.0.8); approved 2026-12-23, built on `claude/project-thread-r30mmj` (ADR-106)
- [[Moving Objects v1]] — people, cars, balls and own 3D files that move during a run (v1.0.4); approved 2026-12-23, built on `feat/moving-objects` (ADR-103)
- [[Website and Manual v1]] — Phase 10 website: home page, manual layout and page list, parts and tutorials; approved 2026-12-23
- [[Manual Feature List v1]] — every feature in v1.0.2, grouped by the manual page that explains it; for Mico's review
- [[Viewport Tools v1]] — Hand/Select tools, box select and multi-select, shorter AI rail label; approved and built 2026-12-18
- [[Phase 9 UI v1]] — gate IC levels in the inspector, mounting shields/HATs/base boards, camera preview; approved 2026-12-21
- [[Phase 7 UI v1]] — written description of the Phase 7 UI (splash, animated-logo loading, wiring snap, Part Builder scroll fields, behaviour scripts, templates, tour, feedback); waiting for Mico
- [[Wire Joints v1]] — heat-shrink sleeves on loose leads, bare tips in screw terminals (ADR-105); built, look to be confirmed by Mico
- [[Jumper Wires v1]] — wires as Dupont jumpers (black housings, male pin or female socket ends, thinner cable, colour cycling); approved and built (ADR-072)
- [[3D Asset Plan]] — Blender plan for all part/board models: build order, modelling approach, GLB standard (pins, controls, budgets), 40-part list, CRUMB-style jumper wires, custom parts made by users' AI
- [[3D Assets Wave 0]] — first 9 models (LED, resistor, buttons, breadboards, Uno-compatible) + Blender pipeline in `tools/blender/`, with preview images
- [[3D Assets Wave 1]] — 19 more models: pots, RGB LED, diodes, transistors, TO-220 parts, capacitors, jumper wire ends
- [[3D Assets Wave 2]] — 19 sensors, actuators, displays and NeoPixels (DHT, LDR, PIR, HC-SR04, soil, relay, servo, buzzers, pump, fan, OLED); 47 models total
- [[3D Assets Wave 3]] — 8 network and MCU boards (ESP32 DevKit, ESP8266 dev, ESP-01, Pico, Pico W, Nano, Pro Mini, Mega 2560); 55 models total
- [[3D Assets Wave 4]] — 25 parts: LCD 16x2 (+ I2C), 7-segment, keypad, touch, switches, IR remote/receiver/obstacle, RC522 + card/tag, MQ-135, motors, L298N, solenoid lock, MB102, LM2596, batteries; 80 models total
- [[3D Assets Wave 5]] — Pi 4 B and Pi 5 compatible Linux boards; 82 models total

## 07 Reports
Rules: [[save-output-to-vault]]. (The first report went to `05 Reports/` because Mico asked for that name.)
- [[Release Setup]] — what Mico must do for signing, the updater, SignPath and the site (chunk E)
- [[Output Parts Audit 2026-12-18]] — every output part checked for simulation and 3D animation in the app path; what was fixed and what still does not work (ADR-067)

## Templates
- [[Decision Template]], [[Handoff Template]]

Original plan doc (React version, superseded on stack): https://claude.ai/artifact/FqVKFM6zhxsioG5V9nSMbu
