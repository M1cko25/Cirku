#!/usr/bin/env node
// Builds the prebuilt firmware the headless template tests read (steps 7.1 and 9.16):
//   packages/emulators/src/fixtures/templates/*.wasm (ESP32 HAL, needs Zig)
//   packages/emulators/src/fixtures/templates/*.hex (Uno, needs the offline arduino-cli)
// Sources are the strings in apps/desktop/src/services/templates/firmware.ts and firmwarePhase9.ts, and in
// apps/desktop/src/services/exampleSketches.ts (the marketplace examples).
//   node tools/templates/build-fixtures.mjs
// Env: CIRKU_ZIG = zig executable (else the bundled/PATH one, see packages/esp32-hal/build.mjs);
//      CIRKU_TAURI = a src-tauri folder that has binaries/ and resources/arduino-data (a full
//      checkout; both are git-ignored). Default: apps/desktop/src-tauri of this checkout.
// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAURI = process.env.CIRKU_TAURI ?? join(ROOT, 'apps', 'desktop', 'src-tauri')
const OUT = join(ROOT, 'packages', 'emulators', 'src', 'fixtures', 'templates')
const SCRATCH = join(ROOT, 'apps', 'desktop', 'build', 'template-build')
const jiti = createJiti(import.meta.url)
const fw = {
  ...(await jiti.import('../../apps/desktop/src/services/templates/firmware.ts')),
  ...(await jiti.import('../../apps/desktop/src/services/templates/firmwarePhase9.ts')),
  ...(await jiti.import('../../apps/desktop/src/services/exampleSketches.ts')),
}
rmSync(SCRATCH, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
mkdirSync(SCRATCH, { recursive: true })

for (const [name, src] of [
  ['smart-room', fw.SMART_ROOM_ESP32],
  ['greenhouse', fw.GREENHOUSE_ESP32],
  ['plant-monitor', fw.PLANT_MONITOR_ESP32],
  ['esp32-pump-servo', fw.ESP32_PUMP_SERVO],
  ['esp32-cam-stream', fw.ESP32_CAM_STREAM],
]) {
  const ino = join(SCRATCH, `${name}.ino`)
  writeFileSync(ino, src)
  execFileSync(
    process.execPath,
    [join(ROOT, 'packages', 'esp32-hal', 'build.mjs'), ino, '-o', join(OUT, `${name}.wasm`)],
    { stdio: 'inherit' },
  )
}

const cli = join(
  TAURI,
  'binaries',
  process.platform === 'win32' ? 'arduino-cli-x86_64-pc-windows-msvc.exe' : 'arduino-cli',
)
mkdirSync(join(SCRATCH, 'user'), { recursive: true })
const y = (p) => p.replace(/\\/g, '/')
const cfg = join(SCRATCH, 'arduino-cli.yaml')
writeFileSync(
  cfg,
  `directories:\n  data: "${y(join(TAURI, 'resources', 'arduino-data'))}"\n  downloads: "${y(join(SCRATCH, 'dl'))}"\n  user: "${y(join(SCRATCH, 'user'))}"\n`,
)
// Uno sketches; the vendored libraries (DHT, Ethernet, ...) come from resources/arduino-libraries.
for (const [name, src] of [
  ['parking-uno', fw.PARKING_UNO],
  ['fire-alarm-uno', fw.FIRE_ALARM_UNO],
  ['sensor-shield-servo-uno', fw.SENSOR_SHIELD_SERVO_UNO],
  ['lcd-menu-uno', fw.LCD_MENU_UNO],
  ['motor-car-uno', fw.MOTOR_CAR_UNO],
  ['ethernet-dht-uno', fw.ETHERNET_DHT_UNO],
  ['example-night-light-uno', fw.NIGHT_LIGHT],
  ['example-traffic-light-uno', fw.TRAFFIC_LIGHT],
  ['example-tank-refill-uno', fw.TANK_REFILL],
]) {
  const sketch = join(SCRATCH, name)
  mkdirSync(join(sketch, 'out'), { recursive: true })
  writeFileSync(join(sketch, `${name}.ino`), src)
  execFileSync(
    cli,
    [
      '--config-file',
      cfg,
      'compile',
      '--fqbn',
      'arduino:avr:uno',
      '--libraries',
      join(TAURI, 'resources', 'arduino-libraries'),
      '--build-path',
      join(sketch, 'out'),
      sketch,
    ],
    { stdio: 'inherit' },
  )
  copyFileSync(join(sketch, 'out', `${name}.ino.hex`), join(OUT, `${name}.hex`))
}
console.log('wrote fixtures/templates/*')
