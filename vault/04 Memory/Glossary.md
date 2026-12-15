---
tags: [memory, glossary]
---
# Glossary

- **Scene** — the 3D world of a project: models, devices, agents, zones.
- **Device** — a board running firmware (Uno, Pico, ESP32).
- **Part** — anything in the library: boards, sensors, actuators, displays, props.
- **Net** — a set of pins electrically connected by wires.
- **Zone** — a region of the scene with its own environment field values.
- **Agent (world)** — a moving thing in the scene, e.g. a walking person. Not to be confused with an AI agent.
- **HAL mode** — ESP32 support where the sketch is compiled against Cirku's own hardware abstraction layer instead of emulating the chip. Behavioural fidelity.
- **Fidelity label** — logic-level / behavioural / cycle-accurate, shown on each part.
- **Project API** — the typed command set used by the UI, the built-in assistant and the MCP server.
- **Slice** — a chunk of simulated time (e.g. 1 ms) an MCU worker runs before syncing.
- **ERC** — electrical rule check (5 V into 3.3 V, missing resistor, ...).
- **Script level** — Raspberry Pi simulation where user Python runs in Pyodide with Cirku's own GPIO/I2C/SPI libraries; no real Linux. Full Linux (Tier 2) runs a Debian arm64 guest in QEMU (later). See ADR-007 and [[Linux Board Simulation]].
- **Sidecar** — an external program the Tauri app ships and runs as a separate process (arduino-cli, cirku-mcp, later QEMU).
- **Toolchain manager** — the in-app screen and service that installs, updates and removes compiler cores.
