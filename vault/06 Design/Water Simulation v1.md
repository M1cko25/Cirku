---
tags: [design, ui, plan]
updated: 2026-12-23
author: Claude
status: approved by Mico 2026-12-23; built on `feat/water-simulation` (ADR-104)
---
# Water Simulation v1 (v1.0.6)

**Goal:** test projects that move, measure or check water (plant watering, tank refill, leak and rain alarms, water quality) and see the water change in 3D.

**Approach (chosen by Mico):** calculated water. Each tank knows its litres, level, cloudiness and salt. The result is exact, repeatable and light on the PC. No splashing particles.

## A. World panel: new "Water" section

```
WATER                          [+ Add v]
                                 Water tank
  (tank)  Tank 1    1.4 / 2 L    Plant pot
  (pot)   Pot 1     soil 32 %    Water tap
  (tap)   Tap 1     open
  Rain    [Off] [Light] [Medium] [Heavy]
          1 hour of rain lasts [1 min v]
```

Empty text: "No water yet. Add a tank, a plant pot or a tap to test pumps, level, rain and water quality sensors."

**Tank settings**
```
[ Tank 1                 ]
Shape           [ Box ] [ Round ]
Size            [20] x [12] x [15] cm
Water at start  ----o------  1.4 L (70 %)
Cloudiness      -o---------  5 NTU      (0 to 3000)
Salt            o----------  0 ppt      (0 to 40, sea = 35)
Leak            [ Off ] [ Drip ] [ Hole ]   height [ 1 ] cm
Lid (keeps rain out)          [off]
Sensor holder on the rim      [on]
```
**Pot settings:** name, size, soil moisture at start, how fast the soil dries (off, slow, fast).
**Tap settings:** name and flow in L/min. It never runs out, like a house water line, and gives clean water.

## B. In the 3D view
- The tank is clear, with a level scale. The water goes from clear blue to brown as it gets cloudier. Salt cannot be seen, so it is shown as a number.
- Drop the pump into a tank and it sits on the bottom.
- **Draw hose** starts at a pump, a tap, a valve or a tank's outlet and ends at a tank, a pot, a valve or the floor. It is drawn like a wire, but thicker and see-through, and shows blue while water flows.
- The valve and the flow sensor are placed in the line: one hose in, one hose out.
- Rain is drawn as falling streaks, fewer on Low graphics.
- An overflow or a leak makes a puddle on the floor that grows with the water lost.
- During a run, a tank has **Add water**, **Empty**, **Add dirt**, **Add salt** and **Leak** buttons, so you can test an alarm by hand.
- Stop puts everything back to its start values.

## C. How the water behaves
- **Pump:** rated flow (100 L/h) x speed, less as the hose end gets higher, nothing above the pump's 0.8 m lift or when it is out of the water.
- **Gravity:** water runs from a tank's outlet when the hose end is lower than the water level.
- **Mixing:** pumped water carries its dirt and salt along, and mixes at once with what is in the next tank. Rain and tap water dilute it.
- **Rain:** fills open tanks and wets pots. Real rain is slow, so one hour of rain can last a minute.
- **Soil:** water raises the moisture; what the soil cannot hold runs out.

## D. Parts

| Part | Reads or does | Based on |
|---|---|---|
| HC-SR04 (in the app) | Distance to the water, from the tank's sensor holder, which points it down | |
| Soil sensors (in the app) | Moisture of the pot they stand in | |
| Mini pump (in the app) | Moves water | |
| Water level sensor (**new**) | Analog value rises as its strip gets covered. On the floor it works as a leak alarm | common strip module |
| Float switch (**new**) | On or off when the water reaches it | |
| Rain sensor (**new**) | Analog and digital, wet in rain or in a puddle | common rain plate module |
| Water valve 12 V (**new**) | Closed without power, opens with power | |
| Flow sensor (**new**) | 450 pulses per litre, 1 to 30 L/min | YF-S201 |
| Turbidity sensor (**new**) | Analog, voltage falls as water gets cloudier, plus a digital output with a threshold | SEN0189 |
| Salinity sensor (**new**) | Analog, voltage rises with salt, up to sea water (10 to 100 mS/cm) | DFR0300-H conductivity probe |

A sensor slider or curve still wins over the water, as it does today.

## E. Limits
- No waves, splashing or water pressure, and water does not damage or short parts.
- Dirt does not settle, and salt does not affect plants or parts.
- The salinity sensor is for salty water. Drinking water is below its range; that needs a TDS sensor, which can be added later.
- The mini pump gives about 1.7 L/min, near the flow sensor's 1 L/min minimum. A slowed pump reads zero, like the real sensor's limit.
- Water has the room's temperature.
- The voltage curves of the turbidity and salinity sensors will be typical ones. Real sensors differ and need calibration.

## F. Old projects and templates
- Old projects behave exactly as before, including the pump that resets a "Drying soil" curve when it has no hose.
- **Plant monitor** gets a tank, a hose and a pot. Other templates stay the same.

## G. Also included
- Tools for the AI assistant and outside AIs, plus the building guide.
- 3D models for the 7 new parts, built with the Blender pipeline (`tools/blender/cirku_parts/water.py`).
- Tests, and a manual page on the website that goes live after v1.0.6 is published.

## Build order
1. Water engine: tanks, pots, taps, hoses, mixing, rain, leaks, with tests.
2. The 7 new parts and their models; HC-SR04 and soil sensors read the water.
3. 3D view: water, hoses, rain, puddles.
4. World panel, tank settings and the buttons used during a run.
5. Plant monitor template, AI tools, manual.

**Done when:** Mico runs the Plant monitor and sees the tank go down and the soil reading go up; a valve refills a tank until the float switch trips; rain and a leak set off their alarms; and **Add dirt** and **Add salt** change the turbidity and salinity readings.

## Sources
- [SEN0189 turbidity sensor](https://wiki.dfrobot.com/Turbidity_sensor_SKU__SEN0189): 0 to 4.5 V analog output, digital output with adjustable threshold. The page does not give an NTU formula.
- [DFR0300-H conductivity sensor](https://wiki.dfrobot.com/dfr0300-h/): 10 to 100 mS/cm, 0 to 3.2 V, made for sea water.
- [SEN0244 TDS sensor](https://wiki.dfrobot.com/sen0244/): 0 to 1000 ppm, 0 to 2.3 V.
- [YF-S201 flow sensor](https://www.olimex.com/Products/Components/Sensors/SNS-FLOW201/): 1 to 30 L/min, 450 pulses per litre.
