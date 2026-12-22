# Example custom parts with controls

Two parts people can press and move while the simulation runs. Neither needs a script. They are for Cirku v1.1.0 or newer.

| File                         | What it is                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| `keypad-4x3.cirkupart`       | 12 keys. Each key connects its row pin (`R1`–`R4`) to its column pin (`C1`–`C3`).    |
| `joystick-module.cirkupart` | Two sliders that spring back (`VRX`, `VRY`, 0 to 5 V) and a press (`SW` to `GND`). |

1. In Cirku, open the Part Builder and choose **Import .cirkupart…**, then save the part.
2. Place the part and wire it. The keypad works with the Arduino `Keypad` library. For the joystick, read `VRX` and `VRY` with `analogRead` and `SW` with `INPUT_PULLUP`.
3. Run. Press the keys on the 3D model, or use the **Controls** section in the Inspector.

Open a part in the Part Builder to see how its controls are set up, and change it to make your own.

To write the files again after a change: `CIRKU_WRITE_EXAMPLE_PARTS=1 npx vitest run apps/desktop/src/services/exampleParts.test.ts`.
