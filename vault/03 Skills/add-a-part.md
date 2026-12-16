---
name: add-a-part
description: Author, validate, test, and register a new Cirku part using Part SDK v1 (part.json Zod schema, property metadata, and pure deterministic behaviour module).
tags: [skills, parts, sdk]
updated: 2026-12-16
---
# add-a-part (Part SDK v1)

Step-by-step guide for adding a sensor, actuator, display, passive component, or board to `@cirku/parts`.
For 3D Blender modelling and GLB export rules, see [[blender-part-asset]] and [[3D Asset Plan]].

## 1. Create the part folder
Create `packages/parts/src/<category>/<part-id>/` where `<category>` is one of:
`actuators | basic | boards | displays | drivers | input | lights | power | prototyping | sensors`
and `<part-id>` is lowercase `^[a-z0-9][a-z0-9_-]*$` matching the folder name.

Required files:
- `part.json` — manifest validated against `partManifestSchema` (`@cirku/parts/sdk`).
- `model.glb` — Y-up, metres, seating origin at `[0, 0, 0]`, `pin_<id>` contact empties ([[3D Asset Plan#3. Asset standard]]).
- `thumbnail.png` — 512 px preview for the Parts palette.
- `symbol.svg` — 2D wiring symbol (pin anchors with `data-pin="<id>"`).

## 2. Author `part.json`
Every manifest must satisfy `partManifestSchema` in `packages/parts/src/sdk/schema.ts`:
- `id`, `name`, `category`, `fidelity` (`logic-level | behavioural | cycle-accurate | full-OS`)
- `pins[]`: unique `id`, `label`, `type` (`digital | analog | power | gnd | i2c | spi | uart | onewire | pwm | passive | terminal | ethernet | anchor | nc`), optional `voltage`, `direction` (`input | output | bidirectional | power | ground | passive | nc`), `position3d` (`[x, y, z]` m), `position2d` (`[x, y]`), `physical` (header pin number)
- `model`: `"model.glb"` or structured `{ path, scale?, boundsM?, animatedNodes?, lightNodes?, screenNode?, senseNodes? }`
- `symbol`: `"symbol.svg"` or structured `{ path, widthMm?, heightMm?, pinAnchors? }`
- `properties`: default values; register any new property key in `PROPERTY_META` (`packages/parts/src/propertyMeta.ts`) so the inspector renders typed units/choices/switches instead of falling back to read-only.
- `connectivity` (optional): `{ kind: "breadboard", columns, rowGroups, rails }` or `{ kind: "groups", groups }`.
- `behaviour` (optional): behaviour module id when the part has runtime simulation logic.

## 3. Write the pure TypeScript behaviour module
Implement `PartBehaviourModule` from `@cirku/parts/sdk` (strictly UI-free and deterministic — **no Vue, Three.js, DOM, `Date.now()`, or `Math.random()`**):

```ts
import type { PartBehaviourModule } from '@cirku/parts/sdk'

export const mySensorBehaviour: PartBehaviourModule = {
  partIds: ['my_sensor'],
  fidelity: 'behavioural',
  create(ctx) {
    // Initialize deterministic state from ctx.properties, ctx.position, ctx.forward, ctx.rng
    return {
      step(inputs) {
        // Read inputs.pins, inputs.pinEdges, inputs.i2cTransactions, inputs.environment, inputs.world, inputs.timeNs
        // Return { pinDrives?, analogVoltages?, pulses?, bridges?, i2cReadResponses?, visual? }
        return {}
      },
      reset() {
        // Restore state to virtual t = 0
      },
    }
  },
}
```

Use `inputs.environment` for local temperature/humidity/light/soil fields, `inputs.world.raycast(...)` for directional obstacle/person distance (HC-SR04), and `inputs.world.senseMotion(...)` for motion cones (PIR).

## 4. Register and test
1. Register the behaviour module in the default `PartBehaviourRegistry` (and through-hole pin offsets in `packages/parts/src/breadboard.ts` if the part plugs into a breadboard).
2. `packages/parts/src/index.ts` auto-discovers `part.json`, `model.glb`, and `thumbnail.png` via `import.meta.glob`.
3. Add a headless Vitest test verifying:
   - `validatePartManifest(manifest)` passes with zero issues and zero unregistered property keys.
   - Behaviour inputs (pins, environment, world) produce expected outputs (pin drives, ADC voltages, pulses, visual state) and identical results after `reset()` with the same seed.
4. Run checks:
   ```sh
   npm test -w @cirku/parts
   npm run lint
   npm run typecheck
   ```
