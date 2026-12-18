---
tags: [report, audit, parts, simulation]
updated: 2026-12-18
author: Joshua (Orca bot, Claude Sonnet 5.5)
status: draft
---
# Output Parts Audit 2026-12-18

Audit of every output part for working simulation and 3D animation **on the path the app uses**: `SimSessionCore` (one `AvrPartRuntimeBridge` per board, any MCU family) → snapshot `leds` / `visuals` → `viewportLiveState` (`ViewportContainer.vue`) → `SceneRig.vue` / `partVisuals.ts` → GLB node names. Nothing was run in the app; Mico checks it. Decision: ADR-067. Folder note: the vault skill says `07 Reports/`, Mico asked for `05 Reports/`; this file is in `05 Reports/` and linked from [[00 Home]].

Tests: `apps/desktop/src/sim/outputPartsAudit.test.ts` (session core + real sketches, fixtures `packages/emulators/src/fixtures/audit-*`), `packages/scene/src/outputPartsGlb.test.ts` (reads the real `.glb` node names and applies the animation to GLB-built trees), `packages/parts/src/behaviours/driversAndRgb.test.ts`, `apps/desktop/src/services/viewportVisuals.test.ts`, plus the PR 46 gate tests in `phase3ExitGate.test.ts`.

## Cross-cutting findings (root causes)
1. The app's own LED solve ignored bridge contacts, so an LED behind a transistor or relay never lit. Fixed: `#solve()` adds the bridges' dynamic contacts and part pin drives.
2. The bridge solve had no board PWM, no user inputs (buttons, pots, bench supplies) and no pin aliases. An ESP8266 guest names pins `GPIO<n>` while the part pins are `D0..D8`, so its drivers were ignored. Fixed (PWM duty, `userInputs`, alias drivers).
3. No board meant no bridge. Fixed: a boardless `NullMcuEmulator` bridge when the project has interactive parts.
4. OLED and LCD textures were drawn upside down (GLB UV v=0 is the pin-header side; the old code flipped rows). Fixed and checked against the GLB UVs.
5. No NeoPixel library was bundled; the ESP32/ESP8266 HAL had no libraries (no `Adafruit_SSD1306.h`). Fixed: `Adafruit_NeoPixel` 1.12.5 vendored; HAL build now collects bundled libraries.

## Audit table
Sim = behaviour runs in the app path. 3D = visual state reaches the scene and the GLB node exists. "Ok" was shown by test, not by eye.

| Part | Sim ok? | 3D ok? | What was wrong | Fix | Test |
|---|---|---|---|---|---|
| led_3mm, led_5mm | yes | yes | Dark behind a transistor or relay (app solve ignored bridges) | session `#solve()` uses bridge contacts | `outputPartsAudit` switching circuit on Uno, Nano, Pico, ESP32, ESP8266, Pi |
| rgb_led_ca, rgb_led_cc | yes (Uno PWM) | yes | No behaviour; solver only does anode/cathode LEDs | new `rgbLed.ts`, `rgb` visual, `applyRgbLed` (`light_r/g/b`, mixed halo) | `driversAndRgb`, `outputPartsAudit` PWM mix (r 0.68, g 0.23, b 0), `outputPartsGlb` |
| buzzer_active, buzzer_passive | yes (audio) | yes | Audio only, nothing to see | `buzzer` visual to `applySoundRings` (3 rings) | `outputPartsGlb`, `viewportVisuals` (no session-level sketch test) |
| servo_sg90 | yes | yes | none found | none | PR 46 gate; `viewportVisuals` |
| relay_1ch | yes | yes | LED behind it never lit | session solve | `outputPartsAudit` (all families) |
| fan_5v_40mm | yes | yes | Direct and via transistor fine at bridge level | none beyond solve | `outputPartsAudit` (speed 0.99 via NPN), `outputPartsGlb` |
| motor_130 | yes | yes | 2 mm round shaft: spin invisible | orange marker paddle on `anim_shaft` | `outputPartsGlb` |
| tt_motor (gear motor) | yes: direct, transistor, L298N, battery, bench PSU | yes (`anim_wheel`) | Nothing behind an L298N | L298N behaviour | `outputPartsAudit` (L298N at 50% PWM: 3.5 V, speed 0.59; polarity reversal) |
| pump_mini | yes | partial | No animation node | body vibration fallback | `outputPartsGlb` |
| solenoid_lock_12v | yes | yes | none found | none | PR 46 gate; `outputPartsGlb` |
| l298n | yes | yes (power LED) | No behaviour | new `l298n.ts`: IN1-4, ENA/ENB (PWM = speed), forward/reverse/brake/coast, VS drop 2 V, enable jumpers | `driversAndRgb` (13 tests), `outputPartsAudit` |
| lcd_1602, lcd_1602_i2c | yes | yes | Texture upside down | row flip removed | `partVisuals`, `outputPartsGlb` orientation, PR 46 gate |
| oled_096_i2c | yes: Uno (A4/A5), ESP32, ESP8266 | yes | Upside down; no `Adafruit_SSD1306.h` on the ESP HALs | flip removed; HAL libraries (GFX, SSD1306, BusIO), `Arduino.h`/`Wire.h`/`SPI.h`/`pgmspace.h` shims | `outputPartsAudit` Adafruit_SSD1306 on Uno, ESP32, ESP8266; `outputPartsGlb` |
| seg7_1digit, seg7_4digit_tm1637 | yes | yes | none found | none | PR 46 gate; `outputPartsGlb` seg7 |
| neopixel_single, neopixel_stick_8, neopixel_strip_8 | Uno yes | yes | No NeoPixel library to compile | `Adafruit_NeoPixel` 1.12.5 vendored | `outputPartsGlb`; stick/strip share the ring's path (not each tested with a sketch) |
| neopixel_ring_16 | Uno yes; **Pico no; ESP32/8266 no** | yes: 16 distinct colours | Library missing; Pico PIO | library vendored | `outputPartsAudit` ring on Uno (ramp), Pico test is `it.fails` |

## Still not working
- **NeoPixel on Pico:** the sketch compiles, but rp2040js has no PIO ("Write to invalid SIO address: 50"). Marked `it.fails`.
- **NeoPixel on ESP32/ESP8266:** the HAL needs a WS2812 timing shim.
- **PWM on ESP32 (HAL `analogWrite` is high at half duty or more) and RP2040 (no PWM events):** RGB mixing and L298N speed by PWM only work on AVR. Pi `PWMLED` is also only on/off.
- ESP32 `Servo` gives a clear `#error`; `LiquidCrystal` and others on the HAL are untested.
- The Rust build changes (`esp32_hal.rs`, `compile.rs`) were not compiled here.
- Buzzer, servo, LCD, seg7 and TM1637 have no session-level sketch test (bridge-level tests exist).
- Mega and the other NeoPixel shapes were not run with a sketch.
- 3D orientation, the shaft marker, sound rings and pump shake come from GLB data and tests; nobody has looked at them.

## Try in the app (Mico)
See the checklist in [[Handoff Log]] (2026-12-18, output parts audit).
