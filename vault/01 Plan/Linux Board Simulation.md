---
tags: [plan, architecture, simulation, linux]
updated: 2026-12-15
author: Claude (Opus 5.5)
status: draft
---
# Linux Board Simulation (Pi 4 / Pi 5)

Mico confirmed on 2026-12-15 that Cirku must also simulate Linux boards. This note proposes how. It is
recorded as [[Decisions]] ADR-007 (proposed). Board models: [[3D Assets Wave 5]].

> **Update 2026-12-15:** Mico accepted this approach and made Cirku desktop-only ([[Decisions]] ADR-008).
> Read "web + desktop" below as desktop only; the Tier 2 web options (cloud runner, qemu-wasm) are dropped.
> Tier 1 is steps 5.8–5.11 in [[Implementation Phases]].

## The problem

A Pi is a Linux computer, not a microcontroller. The MCU emulators we use cannot run it: avr8js
(Uno), rp2040js (Pico) and the ESP32 HAL. Booting real Linux means emulating a 64-bit ARM CPU, RAM, an
SD card and peripherals. That takes seconds to boot, hundreds of MB of RAM, and a large CPU budget.
It is not deterministic either. Most people who put a Pi in an IoT project only use a small slice of
Linux, such as:
- a Python script that reads GPIO, I2C or SPI sensors;
- talking MQTT or HTTP;
- maybe running a dashboard or a broker.

## Recommendation: two runtimes behind the same board model

Both runtimes use the same `pi4b` / `pi5` part, the same 40 pins and the same sim bus. The user picks
the runtime in the board's settings.

### Tier 1: "Python on Pi" (behavioural, web + desktop). Target: Phase 5, next to the ESP32 HAL

- **Python runtime:** CPython compiled to WebAssembly (Pyodide), running in a Web Worker like the
  other boards.
- **Library shims:** Cirku ships small shims of the libraries Pi users actually import:
  - `gpiozero` and `RPi.GPIO` (GPIO, PWM, edge events);
  - `smbus2` (I2C) and `spidev` (SPI);
  - `serial` (UART);
  - `paho-mqtt` and `requests`.

  They map to the same simulated GPIO/I2C/SPI/UART bus and virtual network the MCUs use. A script
  written for a real Pi runs unchanged when it only uses these libraries.
- **Fake filesystem:** a small one with `/home/pi`, a terminal panel showing stdout and a simple
  shell (`python`, `ls`, `cat`, `pip` for pure-Python wheels).
- **What it costs and gives:** it starts instantly, is deterministic (seeded) and works in the browser.
  It is cheap on CPU, so a scene can hold several Pis.
- **Limits:** not real Linux. There is no apt, no systemd, no C programs and no other languages. The
  board's properties say `fidelity: behavioural`.

### Tier 2: "Full Linux" (VM, desktop first). Target: Phase 12 (moved from Phase 8 by ADR-086)

- **Emulator:** QEMU aarch64 (`qemu-system-aarch64`) runs as a separate process. It is GPL, so it
  stays out of process, the same plan as the ESP32 QEMU.
- **Machine type:** we use the generic `virt` machine, not QEMU's `raspi4b`. The reasons:
  - `virt` is faster and well supported (virtio disk and network).
  - QEMU's raspi4b model is only partly complete. Its docs list PCIe and the Ethernet controller as
    missing.
  - QEMU has no Pi 5 model at all.

  "Pi 4" and "Pi 5" become profiles over the same VM: CPU model, RAM, pin map and gpiochip names.
- **Guest image:** a Debian arm64 image built by Cirku, with a `cirku-bridge` service inside. The
  bridge has three parts:
  - **GPIO:** the kernel's `gpio-sim` driver makes a real `/dev/gpiochip`, so `libgpiod`, `gpiozero`
    (lgpio backend) and C programs work unchanged. The bridge copies line states to and from the host
    over virtio-serial (vsock).
  - **I2C, SPI and UART:** the same channel carries them to the simulated devices on the host.
  - **Network:** the VM's virtio-net is joined to Cirku's virtual network, so the Pi reaches the
    in-scene MQTT broker and the other boards.
- **Boot time:** after the first boot, Cirku keeps a QEMU snapshot, so starting a Pi takes a few
  seconds.
- **Images:** users can also bring their own image. We should not redistribute Raspberry Pi OS
  without a licence check, because it contains non-free firmware blobs.
- **Web:** no full VM at first. There are two later options:
  - (a) a cloud VM runner, a separate host because Supabase cannot run VMs, which costs money and
    depends on [[Open Questions]] 2;
  - (b) QEMU compiled to WebAssembly (qemu-wasm). It already boots small aarch64 guests in a
    browser, but slowly. We should prototype it before promising it.

## Why not one runtime

| Option | Real Linux | Web | Speed / scale | Effort |
|---|---|---|---|---|
| Tier 1 only (Python shims) | no | yes | fast, many boards | low |
| Tier 2 only (QEMU VM) | yes | no (or cloud / slow wasm) | slow, 1–2 VMs | high |
| **Both (recommended)** | when needed | yes | fast by default | low now, high later |

Tier 1 covers the common IoT use. It ships early and teaches the same code the user later runs on a
real Pi. Tier 2 adds the realism advanced users want, without blocking the MVP.

## Decisions for Mico

1. Accept the two-tier approach and its phases (Tier 1 in Phase 5, Tier 2 in Phase 8).
2. Tier 2 web: start desktop-only, prototype qemu-wasm, and decide on a cloud runner after
   [[Open Questions]] 2.
3. Guest image: a Cirku Debian image plus bring-your-own (recommended), or try to ship Raspberry Pi OS.

## Sources

- QEMU Raspberry Pi boards (raspi4b and its missing devices): https://qemu.readthedocs.io/en/master/system/arm/raspi.html
- QEMU 9.0 added Raspberry Pi 4B emulation: https://heise.de/-9697761
- QEMU in the browser (x86_64, AArch64, RISC-V guests): https://archive.fosdem.org/2025/schedule/event/fosdem-2025-6290-running-qemu-inside-browser/ ; demo https://ktock.github.io/qemu-wasm-demo/raspi3ap.html
