# First listings for the marketplace

Cirku's own free items for step 11.8, so the marketplace is not empty when it opens. Three whole setups are here. The two parts are in [`../custom-parts`](../custom-parts). That makes five, which is the limit of live listings per person.

None of them is published yet. To publish one: open the file in Cirku, choose **Publish to marketplace…** in the Cirku menu, and copy the texts below into the draft on the website. The licence for all five is **CC0** (anyone may use them for anything), so beginners can copy them without a second thought.

## 1. Night light (`night-light.cirku`, picture `night-light.png`)

An Arduino Uno reads a light sensor and turns on a lamp when the room gets dark. A day in this project takes one minute, so press Run and watch the evening come: the lamp goes on at dusk and off again in the morning. The code uses two levels instead of one, so the lamp does not flicker when the light is just in between. Good first project after blinking an LED. Try it: change `DARK` and `BRIGHT` and see when the lamp switches.

## 2. Traffic light with a button (`traffic-light.cirku`, picture `traffic-light.png`)

Green, yellow and red LEDs on an Arduino Uno, and a button for people who want to cross. Green lasts 10 seconds. Press the button on the breadboard while it runs and green ends early, but never before 3 seconds. The Serial monitor says what is happening. It shows how to wait and listen to a button at the same time. Try it: add a second traffic light for the people who cross.

## 3. Tank that refills itself (`tank-refill.cirku`, picture `tank-refill.png`)

A water tank with a hole in it. A water level sensor tells the Arduino Uno when the water is low, and a relay starts a pump that brings water from a bigger tank. When the level is high enough, the pump stops. You see the water rise and fall in 3D. The pump has its own battery, as it should with real parts. Try it: open the Plotter to see the level go up and down, or change the tank's leak to a drip.

## 4. Keypad 4x3 (`../custom-parts/keypad-4x3.cirkupart`)

A 12-key keypad you can press with the mouse while the simulation runs. Each key connects its row pin (R1 to R4) to its column pin (C1 to C3), as on a real one, so it works with the Arduino `Keypad` library. Needs Cirku 1.0.2 or newer.

## 5. Joystick module (`../custom-parts/joystick-module.cirkupart`)

A two-axis joystick that springs back when you let go. Read VRX and VRY with `analogRead` (0 to 5 V), and the press on SW with `INPUT_PULLUP`. Needs Cirku 1.0.2 or newer.

## Changing a setup

The three files are made by `apps/desktop/src/services/exampleProjects.ts`. After a change, build the sketches with `node tools/templates/build-fixtures.mjs` and write the files again:

`CIRKU_WRITE_EXAMPLE_PROJECTS=1 npx vitest run apps/desktop/src/sim/exampleProjects.test.ts`

The same test runs each setup and checks that it does what its text says.
