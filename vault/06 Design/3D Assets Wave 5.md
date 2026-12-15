---
tags: [design, 3d, assets, report]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: draft
---
# 3D Assets Wave 5

This is wave 5 of the [[3D Asset Plan]]: the Linux boards. Mico confirmed on 2026-12-15 that Cirku must
simulate Linux boards. How they will run is proposed in [[Linux Board Simulation]]. Earlier waves:
[[3D Assets Wave 0]] to [[3D Assets Wave 4]].

![Wave 5 review sheet](assets/wave5/wave5_review_sheet.png)

On the left is the Pi 4 B layout and on the right the Pi 5 layout. Previews of each board are in
`06 Design/assets/wave5/`.

## What was built

Both boards pass the validator. The library now has **82 models**, and one command rebuilds all of
them.

| Part id | What | Tris (budget) | Pins | Controls / lights |
|---|---|---|---|---|
| `pi4b` | 85 × 56 mm, 40-pin header, 2 × USB 3 + 2 × USB 2, Ethernet, USB-C, 2 × micro HDMI, audio jack, camera and display connectors | 1,228 (40k) | 40 GPIO + `PWR_IN` + `ETH` | `light_pwr`, `light_act` |
| `pi5` | Same footprint with Ethernet and USB swapped, no audio jack, 2 × MIPI, PCIe connector, fan, UART and RTC headers, I/O controller | 1,192 (40k) | same 42 | `ctrl_power`, `light_pwr`, `light_act` |

The new file is `boards/pi.py`. It reuses the wave 3 `Board` helper.

## Conventions

- **Placement:**
  - The boards sit on a table, not a breadboard.
  - The 40-pin header is male with the pins up, so a female jumper end goes on the tip.
  - +X is the USB/Ethernet edge and -Y is the power/HDMI edge.
- **Pin ids** are the GPIO names (`GPIO17`). Repeated power pins become `3V3_1`/`3V3_2`, `5V_1`/`5V_2`
  and `GND_1`…`GND_8`.
- **Pin metadata:**
  - Each pin carries `physical` (1–40).
  - The alternate function is in the label, e.g. `GPIO2 (SDA1)` with type `i2c`, or `GPIO18 (PWM0)`.
- **Extra pins:**
  - `PWR_IN` is the USB-C input.
  - `ETH` has the new pin type `ethernet` and joins the board to the virtual network by cable.
- **Properties:**
  - `fidelity: behavioural` and `runtimes: [behavioural-python, linux-vm]`, matching the two tiers in
    [[Linux Board Simulation]].
  - `soc`, `cpu` and `ram_gb` for the profile.
- **No logos (ADR-004):**
  - The silkscreen reads "LINUX SBC 4" / "LINUX SBC 5".
  - The palette names say "Raspberry Pi 4 B compatible" / "Raspberry Pi 5 compatible".

## Known gaps

- Component placement is approximate. Connector positions follow the published mechanical drawings
  within a few mm.
- The microSD slot, the underside parts and the PoE / fan accessories are not modelled.
- Not checked in the app yet.
