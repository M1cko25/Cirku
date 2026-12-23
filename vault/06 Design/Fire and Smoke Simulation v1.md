---
tags: [design, ui, plan]
updated: 2026-12-23
author: Claude
status: approved by Mico 2026-12-23 (ships in v1.1.0, water puts out fire, fire spreads); section I approved too
---
# Fire and Smoke Simulation v1 (v1.1.0)

**Goal:** test fire alarms, smoke alarms and automatic sprinklers, and see the fire and smoke in 3D, without lag.

**Approach:** the same as water. Heat, light and smoke are calculated as a few numbers per fire and per room. The flames and smoke you see are a light effect drawn from those numbers. There is no fluid physics, because that is what would lag.

## A. World panel: new "Fire and smoke" section

```
FIRE AND SMOKE                 [+ Add v]
                                 Candle
  (flame) Fire 1    burning      Small fire
  (smoke) Smoke 1   off          Smoke only
  Room      [4.0] x [4.0] x [2.5] m
  Smoke clears  [Slow] [Normal] [Fast]
  Smoke now     ceiling 1,850 ppm, table 620 ppm
```

Empty text: "No fire yet. Add a candle, a small fire or a smoke source to test flame, smoke and temperature sensors."

**Fire settings**
```
[ Fire 1                 ]
Size           ----o------  20 cm      (candle: fixed)
Smoke          -o---------  low        (low to heavy)
Starts         [ At run ] [ After 10 s ] [ By hand ]
Grows          [ off ]      reaches full size in [30] s
```
**Smoke only** (a smouldering cable, incense) has just the smoke amount and the start.

## B. In the 3D view
- Place and drag a fire like a tank. Flames flicker and light up what is near them.
- Smoke rises from the fire, collects under the ceiling as a grey haze, and gets lower and thicker over time.
- During a run, a fire has **Light**, **Put out** and **More smoke** buttons, so you can test an alarm by hand.
- Cameras in the project see the flames and smoke too, so fire detection with OpenCV can be tried.
- Stop puts everything back to its start values.

## C. How it behaves
- **Heat:** hottest right above the fire, and falls with distance. The room warms slowly.
- **Light:** falls with distance. A candle gives about 1 lux at 1 m; a bigger fire gives more.
- **Smoke:** the room has two layers, ceiling and table height. The ceiling fills first, then the smoke comes down. A sensor right above a fire reads it first.
- **Putting it out:** the button, or water from a hose or rain. A candle goes out at once; a bigger fire needs more water.

## D. Parts

| Part | Reads | Notes |
|---|---|---|
| Flame sensor KY-026 (**new**) | Infrared light of a flame in front of it. Analog voltage falls near a flame; digital output with a threshold screw | 60 degree view, up to about 1 m for a small flame. Walls and people block it. Needs a 3D model |
| MQ-2 smoke sensor (**new**) | Smoke, 300 to 10,000 ppm, analog and digital | Reuses the MQ-135 model with a new label |
| MQ-135 (in the app) | Smoke | Today the room's gas level is always 400 ppm unless you move the sensor's slider. With this it follows the smoke |
| DHT11, DHT22 (in the app) | Heat | They stop at 50 and 80 degrees C, like the real ones |
| Light sensors (in the app) | Light of the fire | |

A sensor slider or curve still wins over the fire, as it does today.

## E. Decided by Mico (2026-12-23)
- Water from hoses and rain puts out fire.
- Fire spreads to objects marked as burnable. The screens are in section I.
- It ships in v1.1.0 together with [[Wire Joints v1]] (Mico, 2026-12-24; before that, v1.0.8 and v1.0.7).

## F. Keeping it fast
- At most 8 fires, and one fixed limit on puffs for the whole scene: 600 on High, 400 on Medium, 120 on Low, however many fires there are.
- All flames are drawn together in one go, and all smoke in another.
- One extra light without shadows for the largest fire. None on Low, where it is only a glow.
- Smoke puffs shrink when the camera is close, because large see-through shapes are what slows Intel graphics.
- A project without fire does none of this work.

### How I will measure lag
On your laptop (i5-12450H, Intel UHD graphics), with the release build and the frame rate script the app already has (`tools/perf/measure-sim-fps.mjs`):

| Scene | Contents |
|---|---|
| 1. Baseline | The app's test room: furnished 5 x 5 m room, 50 parts, 3 boards running code, a walking person, day and night |
| 2. Normal use | The same room with 1 small fire and smoke |
| 3. Worst case | The same room with 8 fires, heavy smoke, heavy rain, and the camera inside the smoke |

Each is measured stopped and running, on High, Medium and Low, right after each other.

**Pass:**
- High stays at 60 fps or more while running, also in scene 3.
- Scene 2 loses at most 10 % against scene 1.
- Low keeps its 30 fps limit.
- The simulation still runs at real-time speed.

If a scene fails, I lower the puff limits before you get it to test. The last recorded result of the test room was 92 to 136 fps on High while running (2026-12-16, before water). This laptop is faster than an older one with Intel UHD 620, so the test does not prove those; Low is meant for them.

## G. Limits
- It is for testing electronics, not for fire safety. The heat and smoke numbers are believable, not exact.
- Smoke does not swirl around objects or go through doors. The room is one box.
- Fire does not burn or damage parts.
- Fans do not move the smoke.
- Real flame sensors can also react to sunlight and lamps. This one reacts only to fire.
- No gas leaks (LPG). The MQ-2 could read them, so they can be added later.

## H. Also included
- A **Fire alarm** template: flame sensor, MQ-2, buzzer, and a relay with a pump that puts the fire out.
- Tools for the AI assistant and outside AIs, plus the building guide.
- Tests, and a manual page on the website that goes live after the release.
- Old projects behave exactly as before.

## Build order
1. Fire and smoke engine with tests.
2. Flame sensor and MQ-2; the existing sensors read the fire.
3. Flames and smoke in 3D, then the lag test.
4. World panel, settings and run buttons.
5. Water puts out fire, template, AI tools, manual.

**Done when:** in the Fire alarm template you light the fire, the flame sensor and MQ-2 set off the buzzer, the pump puts the fire out, the smoke clears, and the lag test passes.

## I. Spreading fire (approved by Mico 2026-12-23)

**1. Things that can burn.** Two ways to get one:
- **+ Add > Burnable box** in the Fire and smoke section: a simple box for a crate, a curtain or a stack of paper, so you don't need a 3D file.
- A 3D file you imported as an obstacle or a prop: turn on **Can burn** in its inspector. A room model can't burn.

```
FIRE AND SMOKE                 [+ Add v]
  (flame) Fire 1       burning      Candle
  (box)   Box 1        62 % heated  Small fire
  (box)   Bookshelf    burning      Smoke only
                                    Burnable box
```

**2. Settings of something burnable** (box, or an imported model with Can burn on)
```
[ Box 1                  ]
Size           [30] x [30] x [30] cm     (box only)
Can burn       [on]
Material       [ Paper ] [ Wood ] [ Fabric ]
Burns for      [ 60 ] s
```
Paper catches fire fastest, then fabric, then wood.

**3. How it spreads**
- A burning thing heats burnable things near it. The closer and the bigger the fire, the faster. A candle only lights something that is almost touching it.
- When it is hot enough it catches fire, and can light the next one. It gives heat, light and smoke like any fire.
- After its burn time it goes out and stays black. Burnt things do not catch fire again in that run.
- Water puts it out, and a wet thing takes longer to catch fire.

**4. In 3D and during a run**
- Selecting a fire shows a faint ring on the floor: how far it can spread now.
- A thing darkens while it heats, burns with flames on it, and ends black.
- The buttons **Light** and **Put out** work on burnable things too.
- Stop brings everything back unburnt.

**5. Limits:** at most 8 things burn at once, to keep the frame rate; the next one waits until another goes out. Parts, wires, people and cars do not catch fire. Burnt things keep their shape.

## Sources
- [KY-026 flame sensor, Joy-IT](https://sensorkit.joy-it.net/en/sensors/ky-026): analog voltage falls as the flame gets stronger, digital output goes high above the threshold.
- [Flame sensor, Core Electronics](https://core-electronics.com.au/flame-sensor.html.md): 760 to 1100 nm, 20 to 100 cm, 60 degrees. A similar module, used for the range and angle.
- [MQ-2, Winsen datasheet](https://www.winsen-sensor.com/d/files/MQ-2.pdf): 300 to 10,000 ppm. It gives the smoke curve only as a drawing, so the app's curve will be a typical one.
