#!/usr/bin/env node
// Builds the Cirku RP2040 boot ROM and regenerates
// packages/emulators/src/rp2040/bootrom.generated.ts.
//
//   node tools/rp2040-bootrom/build.mjs            build and write the generated file
//   node tools/rp2040-bootrom/build.mjs --check    build and fail if the file is out of date
//
// Needs arm-none-eabi-gcc (GCC 12.3, the pqt-gcc 2.2.0 toolchain shipped with arduino-pico
// 3.9.5, is the reference). Set CIRKU_ARM_GCC to the gcc executable to override the default
// location; objcopy is found next to it.
//
// Copyright (C) 2026 Cirku contributors
// SPDX-License-Identifier: GPL-3.0-only

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')
const outFile = join(repo, 'packages/emulators/src/rp2040/bootrom.generated.ts')
const check = process.argv.includes('--check')

function findGcc() {
  if (process.env.CIRKU_ARM_GCC) return process.env.CIRKU_ARM_GCC
  const exe = process.platform === 'win32' ? '.exe' : ''
  const scratch = join(
    tmpdir(),
    'rpcore/data/packages/rp2040/tools/pqt-gcc/2.2.0-d04e724/bin',
    `arm-none-eabi-gcc${exe}`,
  )
  return existsSync(scratch) ? scratch : `arm-none-eabi-gcc${exe}`
}

const gcc = findGcc()
const objcopy = gcc.replace(/gcc(\.exe)?$/, 'objcopy$1')
const version = execFileSync(gcc, ['-dumpversion'], { encoding: 'utf8' }).trim()

const work = mkdtempSync(join(tmpdir(), 'cirku-bootrom-'))
let image
try {
  const elf = join(work, 'rom.elf')
  const bin = join(work, 'rom.bin')
  execFileSync(
    gcc,
    [
      '-mcpu=cortex-m0plus',
      '-mthumb',
      '-Os',
      '-std=gnu11',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-ffreestanding',
      '-fno-builtin',
      '-fno-tree-loop-distribute-patterns',
      '-ffunction-sections',
      '-fdata-sections',
      '-fno-unwind-tables',
      '-fno-asynchronous-unwind-tables',
      '-nostdlib',
      '-Wl,--gc-sections',
      '-Wl,--no-warn-rwx-segments',
      `-Wl,-T,${join(here, 'rom.ld')}`,
      join(here, 'rom.S'),
      join(here, 'rom.c'),
      join(here, 'fp.c'),
      '-lm',
      '-lgcc',
      '-o',
      elf,
    ],
    { stdio: 'inherit' },
  )
  execFileSync(objcopy, ['-O', 'binary', elf, bin], { stdio: 'inherit' })
  const raw = readFileSync(bin)
  image = Buffer.alloc(Math.ceil(raw.length / 4) * 4)
  raw.copy(image)
} finally {
  rmSync(work, { recursive: true, force: true })
}

// ---- sanity checks on the image layout that pico-sdk depends on ----
const u8 = (a) => image[a]
const u16 = (a) => image.readUInt16LE(a)
const u32 = (a) => image.readUInt32LE(a)
const fail = (msg) => {
  throw new Error(`bootrom check failed: ${msg}`)
}
const code = (s) => s.charCodeAt(0) | (s.charCodeAt(1) << 8)

if (image.length > 0x10000) fail(`image is ${image.length} bytes, must be <= 64 KB`)
if (u8(0x10) !== 0x4d || u8(0x11) !== 0x75 || u8(0x12) !== 1) fail('magic')
if (u8(0x13) !== 2) fail('ROM version')
if ((u16(0x18) & 1) !== 1) fail('table lookup pointer is not Thumb')
if ((u32(4) & 1) !== 1) fail('reset vector is not Thumb')

function readTable(ptr) {
  const out = new Map()
  for (let p = ptr; u16(p); p += 4) out.set(u16(p), u16(p + 2))
  return out
}
const funcs = readTable(u16(0x14))
for (const name of ['P3', 'R3', 'L3', 'T3', 'MS', 'S4', 'MC', 'C4', 'UB', 'IF', 'EX', 'RE', 'RP']) {
  const addr = funcs.get(code(name))
  if (!addr || (addr & 1) !== 1) fail(`function ${name}`)
}
for (const name of ['FC', 'CX', 'DT', 'DE', 'WV']) {
  if (!((funcs.get(code(name)) ?? 0) & 1)) fail(`function ${name}`)
}
const data = readTable(u16(0x16))
for (const name of ['SF', 'SD']) {
  const t = data.get(code(name))
  if (!t || t & 3) fail(`data table ${name}`)
  if (u8(t - 2) * 4 < 0x80) fail(`${name} table size byte`)
  for (let i = 0; i < 0x80; i += 4) {
    if ((u32(t + i) & 1) !== 1 || u32(t + i) >= image.length) fail(`${name} entry 0x${i.toString(16)}`)
  }
}
// pico-sdk ROM v2 double sincos shim (double_aeabi.S) calls these fixed addresses.
if (u16(0x3854) !== 0xb500 || u16(0x389c) !== 0x4659 || u16(0x38d8) !== 0x4649) {
  fail('pinned sincos stubs')
}

// ---- generated TypeScript ----
const sha256 = createHash('sha256').update(image).digest('hex')
const b64 = image.toString('base64')
const lines = []
for (let i = 0; i < b64.length; i += 88) lines.push(`  '${b64.slice(i, i + 88)}',`)

const ts = `// GENERATED FILE, do not edit. Rebuild with: node tools/rp2040-bootrom/build.mjs
//
// Cirku RP2040 boot ROM (reports ROM version 2, as an RP2040-B1): reset/boot2 path, ROM
// function and data tables, and the soft float/double tables pico-sdk uses. Built with
// arm-none-eabi-gcc ${version} from tools/rp2040-bootrom (see its README.md).
//
// Licences: Cirku code is GPL-3.0-only. The image links GCC libgcc (GPL-3.0 with the GCC
// Runtime Library Exception) and newlib libm (BSD-style licences). It contains no code from
// the Raspberry Pi boot ROM or mufplib.
//
// ${image.length} bytes, sha256 ${sha256}

const BASE64 = [
${lines.join('\n')}
].join('')

function decode(base64: string): Uint32Array {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const words = new Uint32Array(bytes.length / 4)
  for (let i = 0; i < words.length; i++) words[i] = view.getUint32(i * 4, true)
  return words
}

/** Size of the ROM image in bytes. */
export const CIRKU_RP2040_BOOTROM_BYTES = ${image.length}

/** The Cirku RP2040 boot ROM as little-endian 32-bit words, ready for \`RP2040.bootrom\`. */
export const CIRKU_RP2040_BOOTROM: Uint32Array = decode(BASE64)
`

if (check) {
  const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : ''
  if (current !== ts) {
    console.error(`${outFile} is out of date; run node tools/rp2040-bootrom/build.mjs`)
    process.exit(1)
  }
  console.log(`up to date (${image.length} bytes, sha256 ${sha256})`)
} else {
  writeFileSync(outFile, ts)
  console.log(`wrote ${outFile} (${image.length} bytes, sha256 ${sha256})`)
}
