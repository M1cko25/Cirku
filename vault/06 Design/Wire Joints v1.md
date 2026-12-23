---
tags: [design, ui, scene]
updated: 2026-12-23
author: Claude (Opus 5.6)
status: idea approved by Mico 2026-12-23 ("ok, implement the sleeve, I will check its appearance"); look not yet confirmed
---
# Wire Joints v1

Every wire end used to be an upright black Dupont plug ([[Jumper Wires v1]]), also on parts that only
have loose wires. Now the end matches what it connects to. It is chosen automatically and only changes
the look: circuits and saved projects stay as they are.

| Connects to | End |
|---|---|
| Loose lead (batteries, pump, motors, fan, solenoid lock, water valve, float switch, flow sensor) | 12 mm heat-shrink sleeve in a darker shade of the wire's colour; the cable carries on in line with the lead |
| Screw terminal (relay, L298N, motor and relay shields and HATs, base boards) and the bench supply's binding posts | bare metal tip in the opening |
| Header pins, sockets, breadboard holes | Dupont plug, as before |

- **Cable:** with a joint at either end the cable is one smooth curve that leaves the joint sideways. User bends are kept.
- **Straight and Bent wires:** same sleeve or tip; the bare leg comes down where it ends.
- **Wire inspector:** a joint shows "Heat-shrink sleeve" or "Bare wire tip" instead of Male / Female. A saved Male / Female choice on such a pin is ignored.
- **Breadboard (2D) view:** the end mark is the wire's colour (sleeve) or silver (bare tip).

## Not in this design
- User-built parts: their screw terminals have the pin on top of the block, so they keep the plug.
- Alligator clips and lever connectors (could be parts later).
- DC and USB jacks, LED strip pads and the servo's connector keep the plug.
