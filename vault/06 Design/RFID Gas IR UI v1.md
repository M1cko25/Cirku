---
tags: [design, ui]
created: 2026-12-22
updated: 2026-12-22
author: Claude (Opus 5.6)
status: approved
---
# RFID, gas and obstacle sensor UI v1

Approved by Mico on 2026-12-22 (text description, no Figma) and built for v1.0.1. Decision record: ADR-098 in [[Decisions]].

## RFID: RC522 reader, card, key tag
- **Tap a card while the simulation runs**, in one of two ways:
  - Drag the card or tag in 3D. Within 5 cm of the reader (its "Read range"), the reader sees it. It stays where it is dropped.
  - Select the card and press **Tap card** (on the reader for 1 s, then back) or switch on **Hold on reader**.
- With several readers in the project, a **Reader** list picks which one.
- **UID** is editable while stopped: 4 or 7 bytes in hex. A bad value turns red with "A UID is 4 or 7 bytes in hex, such as DE AD BE EF." and is not saved. Each added or duplicated card gets its own UID.
- Reader inspector: a **Card** tile with the card's name and UID, or "No card".
- Sketches can read and write the card's memory. On Stop, written data is cleared and every card returns to its saved place.

## MQ-135 gas sensor
- **Gas level** slider in ppm while running, with the same curves as the other sensors.
- Tiles: gas level in ppm and the AO voltage. **DO threshold** is a property. No warm-up wait.

## IR obstacle sensor
- Triggers on a person or room object 2 to 30 cm in front; both limits are properties.
- **Object in front** switch triggers it by hand while running. The tile says "Obstacle" or "Clear".
- While the sensor is selected, its beam shows in 3D: amber when clear, red when it sees something.
