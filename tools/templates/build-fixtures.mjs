#!/usr/bin/env node
// Builds the prebuilt firmware the headless template tests read (step 7.1):
//   packages/emulators/src/fixtures/templates/{smart-room,greenhouse,plant-monitor}.wasm (ESP32 HAL, needs Zig)
//   packages/emulators/src/fixtures/templates/parking-uno.hex (Uno, needs the offline arduino-cli)
// Sources are the strings in apps/desktop/src/services/templates/firmware.ts.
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
const fw = await createJiti(import.meta.url).import(
  '../../apps/desktop/src/services/templates/firmware.ts',
)
rmSync(SCRATCH, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
mkdirSync(SCRATCH, { recursive: true })

for (const [name, src] of [
  ['smart-room', fw.SMART_ROOM_ESP32],
  ['greenhouse', fw.GREENHOUSE_ESP32],
  ['plant-monitor', fw.PLANT_MONITOR_ESP32],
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
const sketch = join(SCRATCH, 'parking-uno')
mkdirSync(join(sketch, 'out'), { recursive: true })
mkdirSync(join(SCRATCH, 'user'), { recursive: true })
writeFileSync(join(sketch, 'parking-uno.ino'), fw.PARKING_UNO)
const y = (p) => p.replace(/\\/g, '/')
const cfg = join(SCRATCH, 'arduino-cli.yaml')
writeFileSync(
  cfg,
  `directories:\n  data: "${y(join(TAURI, 'resources', 'arduino-data'))}"\n  downloads: "${y(join(SCRATCH, 'dl'))}"\n  user: "${y(join(SCRATCH, 'user'))}"\n`,
)
execFileSync(
  cli,
  ['--config-file', cfg, 'compile', '--fqbn', 'arduino:avr:uno', '--build-path', join(sketch, 'out'), sketch],
  { stdio: 'inherit' },
)
copyFileSync(join(sketch, 'out', 'parking-uno.ino.hex'), join(OUT, 'parking-uno.hex'))
console.log('wrote fixtures/templates/*')
