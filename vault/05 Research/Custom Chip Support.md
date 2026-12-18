---
tags: [research, emulation]
updated: 2026-12-18
author: Ken (Orca bot)
status: draft
---
# Custom Chip Support

Research into whether users can add unsupported microcontroller families (STM32, nRF52, SAMD, ESP32-C3/C6, PIC, MSP430, etc.) to Cirku via plugins without modifying Cirku's core code, aligned with [[Architecture]] and [[Linux Board Simulation]].

## Verdict

**Yes — it is possible, with clear boundaries.** Users cannot realistically write a full CPU + peripheral emulator from scratch as a simple JSON file, because emulating timers, DMA, ADC, and Wi-Fi/BLE registers is complex. However, **if Cirku exposes a "Chip Backend Plugin" interface**, users *can* add new boards and chip families without touching Cirku's core code by either: (a) dropping in a **Renode** `.repl`/`.resc` platform description (zero code for 1,200+ supported boards like STM32 and nRF52), or (b) wrapping an existing **WASM or sidecar emulator** behind Cirku's pin/bus/clock protocol. The main limits are **slower-than-real-time speed** on heavy sidecars, **incomplete vendor peripherals** (especially proprietary ADC/DMA quirks), and **Wi-Fi/BLE radio physics** (packet-level/socket bridging works; raw RF/BLE PHY does not).

---

## 1. Pluggable Emulator Options

### Comparison Table

| Option | How It Plugs Into Cirku | CPU + Peripherals Covered | Speed | Platforms | Licence | Maturity |
|---|---|---|---|---|---|---|
| **Renode (Antmicro)** | Out-of-process sidecar via TCP socket / `pyrenode3` / custom bridge | ARM Cortex-M (STM32, nRF52, SAMD), RISC-V (ESP32-C3), MSP430; GPIO, UART, I2C, SPI, timers, basic ADC/BLE HCI; **no Wi-Fi RF** | Fast for MCUs (near real-time; deterministic `RunFor` slices) | Win, macOS, Linux (.NET/Mono) | **MIT** | High (1,200+ boards, 800+ peripherals) |
| **QEMU Forks** (`espressif/qemu`, `xPack QEMU Arm`, `qemu-stm32`) | Out-of-process sidecar (stdio / TCP / virtio-serial, like Pi Tier 2) | Xtensa/RISC-V (ESP32-C3/S3), Cortex-M (STM32); UART, timers, GPIO, SPI; Wi-Fi via `slirp`/packet bridge only | Fast JIT (TCG); deterministic with `-icount` | Win, macOS, Linux | **GPL-2.0** (often GPL-2.0-only) | High (Espressif fork); Medium/aging (`qemu-stm32`) |
| **Unicorn Engine** | In-process native/Rust/Node/WASM or sidecar | **CPU instruction set only** (ARM, RISC-V, etc.); **zero peripherals** (all GPIO/UART/I2C/timers must be scripted) | Fast CPU JIT, but heavy hook overhead per MMIO access | Win, macOS, Linux | **GPL-2.0** | High for CPU; poor fit for MCU peripherals |
| **WASM Emulator Plugins** | Web Worker (`Worker` + `postMessage` / SharedArrayBuffer) | Whatever the plugin compiles in (e.g., `avr8js`, `rp2040js`, `simavr` via Emscripten, custom C/Rust) | Near-native for 8/32-bit MCUs; deterministic | All (runs inside Tauri webview) | Depends on plugin (MIT/GPL-3.0/etc.) | High (same model as Wokwi & Cirku's own workers) |
| **Per-Family OSS Emulators** (`simavr`, `picsim`, `gpsim`, `mspsim`) | Sidecar process or Emscripten WASM wrapper | Family-specific: AVR (`simavr`), PIC (`picsim`/`gpsim`), MSP430 (`mspsim`); good GPIO/UART/timers/PWM | Fast, lightweight | Win, macOS, Linux (Java for `mspsim`; MinGW/WSL for `simavr`) | `simavr` GPL-3.0; `picsim`/`gpsim` GPL-2.0+; `mspsim` BSD | Mature for legacy chips; no STM32/ESP32-C6 |

### Option Details

1. **Renode (Antmicro)**
   - **How it plugs in:** Run `renode --disable-xwt -P <port>` (or a small Cirku bridge plugin inside Renode) as a sidecar. Users supply a `.repl` (Renode Platform Language) hardware map and `.resc` startup script—**no C# or Cirku core changes needed** for any chip Renode already models.
   - **Coverage:** Strongest out-of-the-box coverage for **STM32** (F1/F4/F7/H7/L4), **nRF52** (Cortex-M4, GPIO, timers, BLE radio/HCI), and **RISC-V** (including **ESP32-C3**). Supports UART, GPIO, I2C, SPI, and timers; Wi-Fi PHY is not modeled.
   - **Sync:** Renode's Time Framework supports deterministic virtual-time stepping (`RunFor` / `Pause`), matching `sim-core`'s 1 ms slices.

2. **QEMU & Forks (`espressif/qemu`, `xPack QEMU Arm`, `qemu-stm32`)**
   - **How it plugs in:** Separate sidecar process, using the same pattern already planned for Pi Tier 2 in [[Linux Board Simulation]].
   - **Coverage:** `espressif/qemu` handles **ESP32-C3 / ESP32-S3** (UART, timers, crypto, `slirp` networking—not real Wi-Fi RF). `xPack QEMU Arm` targets Cortex-M with semihosting/NVIC, while vendor-specific STM32 DMA/ADC/timers often require `qemu-stm32` forks or custom machine patches.
   - **Sync:** QEMU supports deterministic virtual time via `-icount` and `QEMU_CLOCK_VIRTUAL`, though stepping every 1 ms over IPC adds overhead compared to in-process workers.

3. **Unicorn Engine**
   - **How it plugs in:** CPU emulator extracted from QEMU.
   - **Why it falls short:** Unicorn **only emulates the CPU**—it has no NVIC/interrupt controller, no timers, no UART, no I2C/SPI, and no GPIO. Adding an STM32 via Unicorn would force users to write thousands of lines of register-level MMIO hooks in JS/Rust. Not recommended for user plugins.

4. **WASM Emulator Plugins**
   - **How it plugs in:** A folder/zip containing `manifest.json` + `emulator.wasm` + glue script loaded into a Web Worker inside `packages/emulators`.
   - **Coverage & Speed:** Best UX (zero native installs, sandboxed, instant start, deterministic). Works well for `avr8js`, `rp2040js`, `simavr` (compiled with Emscripten), or `mspsim`-style engines. Heavy targets (full Linux or complex ESP32-S3) are too large/slow in WASM.

5. **Per-Family Open-Source Emulators (`simavr`, `picsim`, `gpsim`, `mspsim`)**
   - **How it plugs in:** Wrapped individually as WASM workers or sidecars (similar to how **PICSimLab** aggregates `picsim`, `simavr`, `gpsim`, `qemu-stm32`, and `qemu-esp32`).
   - **Coverage:** Good for PIC (`picsim`/`gpsim`) and MSP430 (`mspsim`), but each requires its own adapter and lacks modern IoT chips (ESP32-C6, nRF52, SAMD).

---

## 2. How Others Do It

| Tool | Can Users Add New MCU Families? | How It Works |
|---|---|---|
| **Wokwi** | **No** (only peripherals/boards) | Users can create **Custom Boards** (`diagram.json` layout) and **Custom Chips** (`.chip.wasm` in C/Rust/AssemblyScript for sensors/ICs via GPIO/I2C/SPI/UART APIs). Core MCUs (STM32, ESP32-C3, Pico) were built by Wokwi's core team in TypeScript/WASM/C. |
| **Renode** | **Yes** (declarative + C# plugins) | Users define new boards and SoCs in `.repl` text files using existing CPU/peripheral blocks, and can load C# peripheral models dynamically at runtime without rebuilding Renode. |
| **Proteus VSM** | **Yes** (for C++ experts) | Exposes the **Proteus VSM SDK**: users draw the schematic symbol and compile a Windows C++ `.dll` implementing the CPU pipeline, registers, and SPICE pin states. High barrier to entry. |
| **SimulIDE** | **Partially** | Supports XML/subcircuit definitions for passive/logic parts; new MCUs require C++ code inside SimulIDE (or wrapping `simavr`/`gpsim`). |
| **Tinkercad Circuits** | **No** | Closed platform; fixed library (Arduino Uno, ATtiny, micro:bit). |

---

## 3. Recommendation for Cirku: A "Chip Backend Plugin" Interface

Cirku should introduce a single **Chip Backend Plugin** contract (`packages/emulators`) supporting **two runtimes** behind the same interface:
1. **Worker WASM runtime** (preferred for lightweight 8/32-bit MCUs, zero install).
2. **Sidecar RPC runtime** (for **Renode** first, and **QEMU forks** second—reusing the Tauri sidecar + local socket pattern from [[Linux Board Simulation]]).

### What the Plugin Interface Needs
A plugin package (e.g., `~/.cirku/plugins/chips/<chip-id>/`) contains `chip.json` (pinout, voltage, clock MHz, compiler FQBN/command, runtime type) plus either `emulator.wasm` or a sidecar launch command (`renode`, `qemu`, etc.) speaking a minimal JSON-RPC / binary-frame protocol:

- **Lifecycle:** `init(firmwareBytes, seed)`, `reset()`, `step(durationUs)` → returns `actualUs`
- **GPIO / PWM:** `setPin(pin, voltageOrLevel)` / `onPinChange(pin, level, dutyCycle)`
- **Buses:** `uartTx/Rx(port, bytes)`, `i2cTransfer(bus, addr, writeBytes) -> readBytes`, `spiTransfer(bus, cs, txBytes) -> rxBytes`
- **Analog:** `readAdc(channel) -> voltage`
- **Network (optional):** `netSendFrame(bytes)` / `onNetRecvFrame(bytes)` bridged to `sim-core`'s virtual Wi-Fi/MQTT layer

### What Users Can Add vs. What Needs Cirku Code
- **Users can add without changing Cirku:**
  - Any board supported by **Renode** (STM32, nRF52, ESP32-C3, RISC-V, etc.) by providing a `.repl`/`.resc` + `chip.json` pin map + `arduino-cli` core URL.
  - Any custom **WASM MCU emulator** compiled to Cirku's Worker interface (e.g., PIC via `picsim` WASM, MSP430).
  - Custom **Arduino cores or external build commands** outputting `.hex`/`.elf`/`.uf2`/`.bin`.
- **Still needs Cirku core code (once, upfront):**
  - Building the generic **Chip Plugin Loader** + **Sidecar RPC bridge** + **Renode adapter** in `packages/emulators` and `src-tauri`.
  - Mapping **Wi-Fi/BLE** for new chips (each vendor's Wi-Fi/BLE driver is proprietary; either QEMU `slirp`/socket bridge or HAL shims are needed).

### Keeping 3D Sim Timing in Sync
In [[Architecture]], `sim-core` advances in **1 ms virtual-time slices**.
- **Lock-step stepping:** At each slice, `sim-core` sends `step(1000)` (1,000 µs) to every active chip backend and waits for all backends to finish the slice before updating sensors, 3D agents, and network queues.
- **Renode / QEMU:** Renode uses `Emulation.RunFor("00:00:00.001")` over its socket/bridge; QEMU uses `-icount` virtual-clock limits. If a heavy sidecar falls behind wall-clock time, `sim-core` slows virtual time proportionally (or drops to "best-effort" mode with a UI indicator) so 3D sensors and MCU timers never drift apart.

### Rough Effort for v1
- **Generic Chip Plugin Manifest + Worker WASM interface:** **2–3 person-weeks** (cleanly abstracts what `avr8js`/`rp2040js` already do).
- **Renode Sidecar Adapter (`.repl`/`.resc` loader + 1 ms `RunFor` sync + GPIO/UART/I2C/SPI bridge):** **3–4 person-weeks**.
- **Total for v1 (WASM + Renode):** **~5–7 person-weeks**.

---

## 4. Licence Fit (Cirku is GPL-3.0)

| Component | Licence | Can It Ship / Link With Cirku (GPL-3.0)? |
|---|---|---|
| **Cirku** | GPL-3.0 | — |
| **Renode** | **MIT** | **Yes, directly or as sidecar.** MIT is fully compatible with GPL-3.0. |
| **QEMU / Espressif QEMU / xPack QEMU** | **GPL-2.0** (parts GPL-2.0-only) | **Sidecar only.** GPL-2.0-only and GPL-3.0 cannot be linked into the same binary, but running QEMU as a **separate process** over IPC/sockets keeps them legally separate (same pattern as [[Linux Board Simulation]]). |
| **Unicorn Engine** | **GPL-2.0** | **Sidecar only** (if GPL-2.0-only); cannot be statically/dynamically linked into GPL-3.0 core. |
| **`simavr` / `mspsim`** | GPL-3.0 / BSD | **Yes**, compatible with GPL-3.0. |
| **`picsim` / `gpsim`** | GPL-2.0+ | **Yes** (the `+` allows upgrading to GPL-3.0), or safer as a sidecar. |

> **Practical rule:** Keep **all** user-supplied and third-party native emulators (especially QEMU) **out of process** via Tauri sidecars + local sockets/stdio, and **WASM plugins** isolated in Web Workers.

---

## 5. Summary Limits

1. **Speed:** In-process WASM workers (`avr8js`, `rp2040js`, `simavr`) easily run 10+ boards at real time. External **Renode** or **QEMU** sidecars add IPC overhead (~1 ms slice round-trips) and heavy RAM/CPU usage—expect **1–3 sidecar boards** comfortably at real time on a mid-range laptop.
2. **Peripheral coverage:** GPIO, UART, I2C, SPI, and basic timers work reliably via Renode/QEMU. Complex analog peripherals (high-speed ADC, DMA-driven NeoPixels, touch pins, custom PWM dead-time) often fail or behave behaviourally unless explicitly modeled.
3. **Wi-Fi / BLE:** Users **cannot** get working Wi-Fi/BLE just by dropping in a `.repl` file. IP networking (MQTT/HTTP) works only when bridged via a HAL shim, QEMU `slirp`/virtio-net, or an HCI-over-socket bridge (for BLE in Renode).

---

## Sources (accessed 2026-12-18)

- Renode documentation (`.repl` / `.resc`, Time Framework, external control / `pyrenode3`): https://renode.readthedocs.io/ and https://antmicro.com/
- Wokwi Custom Chips API & Custom Boards: https://docs.wokwi.com/chips-api/getting-started
- Espressif QEMU (`espressif/qemu`): https://github.com/espressif/qemu and https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/api-guides/tools/qemu.html
- QEMU Virtual Clock & `-icount` documentation: https://www.qemu.org/docs/master/system/invocation.html
- xPack QEMU Arm: https://xpack-dev-tools.github.io/qemu-arm-xpack/
- Unicorn Engine (GPL-2.0): https://www.unicorn-engine.org/
- `simavr` (AVR), `mspsim` (MSP430), `PICSimLab` (`picsim`, `gpsim`, `qemu-stm32`): https://github.com/buserror/simavr , https://github.com/mspsim/mspsim , https://github.com/lcgamboa/picsimlab
- Proteus VSM SDK (Labcenter Electronics): https://www.labcenter.com/
- GNU GPL License Compatibility (FSF / FOSSA): https://www.gnu.org/licenses/gpl-faq.html
