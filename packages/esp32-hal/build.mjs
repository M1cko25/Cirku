#!/usr/bin/env node
// Compiles an Arduino sketch against the Cirku ESP32 HAL into a WebAssembly module (ADR-046).
//
//   node packages/esp32-hal/build.mjs <sketch.ino> -o <out.wasm> [--esp8266] [--cc "<compiler command>"]
//
// `--esp8266` builds for the ESP8266 (NodeMCU / ESP-01) with -DCIRKU_ESP8266 (ADR-054).
//
// The compiler is a clang that targets wasm32-wasi with a WASI sysroot. By default this runs
// `zig c++` (Zig bundles clang, wasm-ld and wasi-libc): the Zig bundled with the desktop app
// (`apps/desktop/src-tauri/resources/zig`, filled by `npm run prefetch:toolchains`) when present,
// otherwise `zig` from PATH. CIRKU_ZIG may name a zig executable (the path may contain spaces);
// CIRKU_WASM_CXX or --cc (split on spaces) selects another compiler, e.g. wasi-sdk's
// `clang++ --sysroot=<wasi-sysroot>`. The desktop app runs the same steps in Rust
// (`apps/desktop/src-tauri/src/commands/esp32_hal.rs`); keep the two in step.
// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HAL = dirname(fileURLToPath(import.meta.url))
const BUNDLED_ZIG = join(
  HAL,
  '..',
  '..',
  'apps',
  'desktop',
  'src-tauri',
  'resources',
  'zig',
  process.platform === 'win32' ? 'zig.exe' : 'zig',
)

/** The compiler as `[executable, ...leading args]`. */
export function resolveCompiler(cc) {
  const custom = cc ?? process.env.CIRKU_WASM_CXX
  if (custom) return custom.split(' ').filter(Boolean)
  if (process.env.CIRKU_ZIG) return [process.env.CIRKU_ZIG, 'c++']
  if (existsSync(BUNDLED_ZIG)) return [BUNDLED_ZIG, 'c++']
  return ['zig', 'c++']
}

/**
 * Arduino's builder adds prototypes for functions defined in the sketch so they can be used
 * before their definition. This does the same for top-level definitions that start at column 0.
 */
export function addPrototypes(source) {
  const prototypes = []
  const re =
    /^((?:static\s+|inline\s+)*(?:unsigned\s+|signed\s+|const\s+)*[A-Za-z_][\w:<>]*(?:\s*[*&]+\s*|\s+))([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{/gm
  for (const m of source.matchAll(re)) {
    const [, type, name, params] = m
    if (['if', 'for', 'while', 'switch', 'return', 'else'].includes(name)) continue
    if (/^\s*(?:class|struct|enum|namespace|typedef|template)\b/.test(type)) continue
    if (name === 'setup' || name === 'loop') continue
    prototypes.push(`${type.trim()} ${name}(${params.replace(/=[^,)]*/g, '').trim()});`)
  }
  // Insert after the last #include so user types from headers are known.
  const lines = source.split('\n')
  let lastInclude = -1
  lines.forEach((line, i) => {
    if (/^\s*#\s*include\b/.test(line)) lastInclude = i
  })
  const at = lastInclude + 1
  const head = lines.slice(0, at).join('\n')
  const tail = lines.slice(at).join('\n')
  return { head, prototypes, tail, tailLine: at + 1 }
}

/**
 * @param {string} sketchPath
 * @param {string} outPath
 * @param {string} [cc] compiler command (see resolveCompiler)
 * @param {{ halDir?: string, esp8266?: boolean, env?: NodeJS.ProcessEnv, stdio?: import('node:child_process').StdioOptions }} [options]
 *   `halDir`: a copy of this package's `include` + `src` (e.g. the bundled resource copy)
 */
export function buildSketch(sketchPath, outPath, cc, options = {}) {
  const halDir = options.halDir ?? HAL
  const source = readFileSync(sketchPath, 'utf8')
  const name = basename(sketchPath)
  const { head, prototypes, tail, tailLine } = addPrototypes(source)
  const work = mkdtempSync(join(tmpdir(), 'cirku-hal-'))
  try {
    const cpp = join(work, 'sketch.cpp')
    writeFileSync(
      cpp,
      [
        '#include <Arduino.h>',
        `#line 1 "${name}"`,
        head,
        ...prototypes,
        `#line ${tailLine} "${name}"`,
        tail,
      ].join('\n'),
    )
    const command = resolveCompiler(cc)
    const zig = basename(command[0]).startsWith('zig')
    const args = [
      ...command.slice(1),
      zig ? '-target' : '--target=wasm32-wasi',
      ...(zig ? ['wasm32-wasi'] : []),
      '-mexec-model=reactor',
      '-Os',
      '-std=gnu++17',
      '-fno-exceptions',
      '-fno-rtti',
      '-Wall',
      '-Wno-unused-function',
      ...(options.esp8266 ? ['-DCIRKU_ESP8266=1'] : []),
      '-I',
      join(halDir, 'include'),
      join(halDir, 'src', 'cirku_hal.cpp'),
      cpp,
      '-Wl,--strip-all',
      '-o',
      outPath,
    ]
    mkdirSync(dirname(resolve(outPath)), { recursive: true })
    execFileSync(command[0], args, { stdio: options.stdio ?? 'inherit', env: options.env })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const sketch = args.find(
    (a, i) => !a.startsWith('-') && args[i - 1] !== '-o' && args[i - 1] !== '--cc',
  )
  const out = args[args.indexOf('-o') + 1]
  const cc = args.includes('--cc') ? args[args.indexOf('--cc') + 1] : undefined
  if (!sketch || !out || args.indexOf('-o') < 0) {
    console.error(
      'usage: node build.mjs <sketch.ino> -o <out.wasm> [--esp8266] [--cc "<compiler>"]',
    )
    process.exit(2)
  }
  buildSketch(sketch, out, cc, { esp8266: args.includes('--esp8266') })
}
