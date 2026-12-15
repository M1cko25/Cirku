---
name: add-part
description: Use when adding a sensor, actuator, display, or board to the Cirku part library.
---
# add-part

1. Create `packages/parts/src/<category>/<part-id>/` with:
   - `part.json` — id, name, category, pins (id, label, type: digital|analog|power|gnd|i2c|spi|uart|onewire, voltage), properties (with defaults), `fidelity` (logic-level | behavioural | cycle-accurate), model path, 2D symbol path, datasheet URL.
   - `model.glb` — under 50k triangles, origin at mounting base, Y-up, metres. Pins as named empty nodes `pin_<id>` so wires attach. Full standard and Blender steps: [[blender-part-asset]] / [[3D Asset Plan]].
   - `symbol.svg` — 2D wiring symbol, pin anchors with `data-pin="<id>"`.
   - `behaviour.ts` — implements `PartBehaviour` from `packages/parts/src/sdk`: `init(ctx)`, `onPinChange(pin, level)`, `onTick(simTime)`, `sampleEnvironment(env)` as needed. No DOM, no `Date.now()`; use `ctx.clock` and `ctx.rng`.
2. Register it in `packages/parts/src/index.ts`.
3. Add a headless test `behaviour.test.ts`: drive pins / environment, assert outputs (e.g. DHT22 returns encoded temp within protocol timing).
4. Add an electrical rule if the part has a known hazard (e.g. 3.3 V only).
5. Add it to the palette category and give it a one-paragraph `description` for the AI assistant (`get_part_datasheet`).
6. Verify in the app: place it, wire it to an Uno, run an example sketch.
