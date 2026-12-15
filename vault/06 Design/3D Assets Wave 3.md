---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: reviewed
---
# 3D Assets Wave 3

This is wave 3 of the [[3D Asset Plan]]: the network and microcontroller boards that Phase 5 needs
(ESP32 HAL, Pico), plus the AVR boards that run on the existing AVR emulation. Mico approved wave 2 on
2026-12-15 ("good, next"). Earlier waves: [[3D Assets Wave 0]], [[3D Assets Wave 1]], [[3D Assets Wave 2]].

![Wave 3 review sheet](assets/wave3/wave3_review_sheet.png)

The sheet shows the ESP32 DevKit V1, ESP8266 dev board and ESP-01 on the top row, then the Pico,
Pico W, Nano, Pro Mini and Mega 2560. Per-part previews are in `06 Design/assets/wave3/`.

## What was built

All 8 boards pass the validator. The library now has **55 models**, and they all rebuild with one
command, which exits 0.

| Part id | What | Tris (budget) | Pins | Controls / lights |
|---|---|---|---|---|
| `esp32_devkit_v1` | 30-pin DevKit, Wi-Fi/BT module with a meander antenna, micro USB | 750 (20k) | 30, DOIT pinout | `ctrl_en`, `ctrl_boot`, `light_power`, `light_gpio2` |
| `esp8266_nodemcu` | NodeMCU v2 (0.9" rows), Wi-Fi module, micro USB | 714 (20k) | 30, v2 pinout | `ctrl_rst`, `ctrl_flash`, `light_gpio2` |
| `esp01` | ESP-01 with a 2 × 4 header and PCB antenna | 386 (20k) | GND, IO2, IO0, RX, TX, EN, RST, 3V3 | `light_power`, `light_tx` |
| `pico` | RP2040 board with 40 pins, BOOTSEL and micro USB | 938 (20k) | GP0–GP28, power, RUN | `ctrl_bootsel`, `light_gp25` |
| `pico_w` | Same board with a wireless can and antenna | 964 (20k) | same 40 | `ctrl_bootsel`, `light_led` |
| `nano` | 0.6" rows, mini USB, ATmega328P | 866 (20k) | 30 (D0–D13, A0–A7, power) | `ctrl_reset`, `light_tx/rx/power/l13` |
| `pro_mini` | 5 V board with 0.6" rows and a right-angle FTDI header | 806 (20k) | 24 + 6 FTDI (side pins, +X) | `ctrl_reset`, `light_power`, `light_l13` |
| `mega2560` | Uno layout + comm, A8–A15 and the 2 × 18 header | 2,218 (40k) | 92 incl. ICSP | `ctrl_reset`, `light_l13/tx/rx/power` |

Textures are 1024 px for the small boards and 2048 px for the Mega.

## New pipeline pieces

- `boards/devboards.py` defines a `Board` helper:
  - pin rows with silkscreen labels;
  - duplicate names made unique automatically (`GND_1`, `GND_2` …, with labels kept);
  - USB connectors (micro, mini, C), SMD buttons as `ctrl_` controls and status `light_`s;
  - a Wi-Fi module (PCB, printed shield and meander antenna) and an antenna drawn on the silkscreen.
- `boards/mega.py` reuses the Uno's label and pin-type rules.

## Conventions

- Breadboard boards follow the module convention: pins point down, tips 6 mm below the breadboard
  surface.
- The USB or antenna end is +X and the left pin row seen from above is +Y, matching the printed pinout
  diagrams.
- Pin ids are the board's printed names, with `~`, spaces and `/` removed. Repeats get `_1`, `_2`
  suffixes and the `label` keeps the printed name: ESP32 `TX0` stays `TX0`, Pico `GND_1`…`GND_7` and
  `AGND`.
- There are no logos or brand wordmarks. The silkscreens read "ESP32 DEV BOARD", "ESP8266 DEV BOARD",
  "RP2040 BOARD", "NANO compatible", "PRO MINI compatible 5V" and "MEGA 2560 compatible". The palette
  names say "compatible" too.

## Known gaps and things to check

- Component placement is approximate. Header grids and pin orders follow the published pinouts, but
  check the Mega's extra headers and the ESP-01 pin order against a drawing before marking them
  reviewed. The Nano and Pro Mini inner pads (A4–A7) and the Nano ICSP pins are drawn but have no pins.
- **Pi 4 and Pi 5** are wave 5 and need the Phase 8 decision on Linux boards.
- The Pico debug pads (SWCLK, GND, SWDIO) are drawn but are not pins yet.
- Not checked in the app yet.
