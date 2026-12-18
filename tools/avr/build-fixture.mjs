#!/usr/bin/env node
// Compiles packages/emulators/src/fixtures/<name>/<name>.ino for the Uno with the bundled offline
// arduino-cli and writes packages/emulators/src/fixtures/<name>.hex (the prebuilt copy the headless
// tests read when no arduino-cli is installed). Needs apps/desktop/src-tauri/binaries and
// resources/arduino-data (copy them from a full checkout; they are git-ignored).
//   node tools/avr/build-fixture.mjs <name> [--fqbn arduino:avr:uno]
// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TAURI = join(ROOT, 'apps', 'desktop', 'src-tauri')
const cli = join(
  TAURI,
  'binaries',
  process.platform === 'win32' ? 'arduino-cli-x86_64-pc-windows-msvc.exe' : 'arduino-cli',
)
const name = process.argv[2]
const fqbn = process.argv.includes('--fqbn') ? process.argv[process.argv.indexOf('--fqbn') + 1] : 'arduino:avr:uno'
if (!name || !existsSync(cli)) {
  console.error('usage: build-fixture.mjs <name>  (needs src-tauri/binaries/arduino-cli*)')
  process.exit(2)
}
const fixtures = join(ROOT, 'packages', 'emulators', 'src', 'fixtures')
const scratch = join(ROOT, 'apps', 'desktop', 'build', 'fixture-build', name)
rmSync(scratch, { recursive: true, force: true })
mkdirSync(join(scratch, 'user'), { recursive: true })
mkdirSync(join(scratch, 'out'), { recursive: true })
const y = (p) => p.replace(/\\/g, '/')
const cfg = join(scratch, 'arduino-cli.yaml')
writeFileSync(
  cfg,
  `directories:\n  data: "${y(join(TAURI, 'resources', 'arduino-data'))}"\n  downloads: "${y(join(scratch, 'dl'))}"\n  user: "${y(join(scratch, 'user'))}"\n`,
)
execFileSync(
  cli,
  ['--config-file', cfg, 'compile', '--fqbn', fqbn, '--libraries', join(TAURI, 'resources', 'arduino-libraries'), '--build-path', join(scratch, 'out'), join(fixtures, name)],
  { stdio: 'inherit' },
)
copyFileSync(join(scratch, 'out', `${name}.ino.hex`), join(fixtures, `${name}.hex`))
console.log(`wrote fixtures/${name}.hex (${readFileSync(join(fixtures, `${name}.hex`), 'utf8').length} bytes)`)
