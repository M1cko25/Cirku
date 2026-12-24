#!/usr/bin/env node
/**
 * Build-time prefetch for Cirku's bundled toolchains (ADR-009, bundle-arduino-toolchain skill).
 * - Downloads the pinned `arduino-cli` sidecar binary into `src-tauri/binaries/` and installs the
 *   pinned `arduino:avr` core into `src-tauri/resources/arduino-data/`.
 * - `--only=zig` (developers only): downloads the pinned Zig (the ESP32 HAL compiler, ADR-046)
 *   into `build/` and copies a trimmed copy into `src-tauri/resources/zig/` for the ignored Rust
 *   fixture test. The app does NOT bundle Zig: it downloads it on first ESP32 compile
 *   (`src-tauri/src/commands/zig_toolchain.rs`, ADR-052).
 * - The ESP32 HAL is bundled straight from `packages/esp32-hal` by tauri.conf.json (no copy step).
 * All outputs are git-ignored. NEVER installs anything system-wide.
 *
 *   node scripts/prefetch-toolchains.mjs [--only=arduino|zig|hal]
 */

import { createHash } from 'node:crypto'
import { Zip, ZipDeflate } from 'fflate'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  openSync,
  writeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DESKTOP_DIR = resolve(__dirname, '..')
const TOOLCHAINS_JSON_PATH = join(DESKTOP_DIR, 'toolchains.json')
const BINARIES_DIR = join(DESKTOP_DIR, 'src-tauri', 'binaries')
const ARDUINO_DATA_DIR = join(DESKTOP_DIR, 'src-tauri', 'resources', 'arduino-data')
const BUILD_DIR = join(DESKTOP_DIR, 'build')
const BUNDLE_PACK_DIR = join(DESKTOP_DIR, 'src-tauri', 'resources', 'arduino-bundle')
const BUNDLE_META_PATH = join(ARDUINO_DATA_DIR, 'cirku-bundle.json')
const BLINK_FIXTURE_DIR = join(DESKTOP_DIR, 'fixtures', 'Blink')
const REPO_DIR = resolve(DESKTOP_DIR, '..', '..')
const ZIG_RESOURCE_DIR = join(DESKTOP_DIR, 'src-tauri', 'resources', 'zig')
const ZIG_META_PATH = join(ZIG_RESOURCE_DIR, 'cirku-zig.json')
const HAL_SOURCE_DIR = join(REPO_DIR, 'packages', 'esp32-hal')
const HAL_FIXTURE_INO = join(
  REPO_DIR,
  'packages',
  'emulators',
  'src',
  'fixtures',
  'esp32',
  'hal-mqtt',
  'hal-mqtt.ino',
)

/**
 * Keep in step with ZIG_KEEP in `src-tauri/src/commands/zig_toolchain.rs` (what the app unpacks).
 * The parts of a Zig release that `zig c++ -target wasm32-wasi` reads (paths relative to the
 * unpacked release root; the zig executable is added separately). Zig locates `lib/` next to its
 * executable and compiles compiler_rt, wasi-libc, libc++ and libc++abi from these sources on first
 * use. Verified by building the hal-mqtt fixture with the trimmed copy and an empty cache.
 */
const ZIG_KEEP = [
  'LICENSE',
  'lib/std',
  'lib/c',
  'lib/c.zig',
  'lib/compiler_rt',
  'lib/compiler_rt.zig',
  'lib/ubsan_rt.zig',
  'lib/zig.h',
  'lib/include',
  'lib/libc/musl',
  'lib/libc/wasi',
  'lib/libc/include/generic-musl',
  'lib/libc/include/wasm-wasi-musl',
  'lib/libcxx',
  'lib/libcxxabi',
]

function detectTargetTriple() {
  const fromEnv = process.env.TAURI_ENV_TARGET_TRIPLE || process.env.CARGO_BUILD_TARGET
  if (fromEnv && fromEnv.trim()) return fromEnv.trim()

  const out = execFileSync('rustc', ['-vV'], { encoding: 'utf8' })
  const match = /^host:\s*(\S+)/m.exec(out)
  if (!match) {
    throw new Error('Could not determine Rust host target triple from `rustc -vV`.')
  }
  return match[1]
}

function sha256File(filePath) {
  const hash = createHash('sha256')
  hash.update(readFileSync(filePath))
  return hash.digest('hex')
}

async function downloadFile(url, destPath) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Cirku-Prefetch-Toolchains/1.0' },
  })
  if (!res.ok) {
    throw new Error(`Download failed (${res.status} ${res.statusText}): ${url}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  mkdirSync(dirname(destPath), { recursive: true })
  writeFileSync(destPath, buf)
}

function dirSizeBytes(p) {
  const st = statSync(p)
  if (!st.isDirectory()) return st.size
  let total = 0
  for (const name of readdirSync(p)) total += dirSizeBytes(join(p, name))
  return total
}

function mb(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Download (if needed) and verify an archive into build/. */
async function fetchVerified(url, archiveName, sha256) {
  const archivePath = join(BUILD_DIR, archiveName)
  if (!existsSync(archivePath) || sha256File(archivePath) !== sha256) {
    console.log(`[prefetch-toolchains] Downloading ${url} ...`)
    await downloadFile(url, archivePath)
  }
  const actualSha = sha256File(archivePath)
  if (actualSha !== sha256) {
    rmSync(archivePath, { force: true })
    throw new Error(`SHA-256 mismatch for ${archiveName}: expected ${sha256}, got ${actualSha}`)
  }
  console.log(`[prefetch-toolchains] Verified SHA-256 for ${archiveName}`)
  return archivePath
}

/**
 * bsdtar unpacks .zip and .tar.xz. On Windows prefer the one in System32: a GNU tar earlier on PATH
 * (Git Bash, MSYS2) cannot read .zip and treats `C:\...` as a remote host.
 */
function tarCommand() {
  if (process.platform === 'win32') {
    const systemTar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    if (existsSync(systemTar)) return systemTar
  }
  return 'tar'
}

function yamlPath(p) {
  return p.replace(/\\/g, '/')
}

async function prefetchArduino(config, triple) {
  const target = config.arduinoCli.targets[triple]
  if (!target) {
    throw new Error(`Unsupported target triple "${triple}" in toolchains.json.`)
  }

  const isWindows = triple.includes('windows')
  const sidecarName = isWindows ? `arduino-cli-${triple}.exe` : `arduino-cli-${triple}`
  const sidecarPath = join(BINARIES_DIR, sidecarName)

  const expectedMeta = {
    cli: config.arduinoCli.version,
    avr: config.cores.avr.version,
    triple,
  }

  if (existsSync(sidecarPath) && existsSync(BUNDLE_META_PATH)) {
    try {
      const current = JSON.parse(readFileSync(BUNDLE_META_PATH, 'utf8'))
      if (
        current.cli === expectedMeta.cli &&
        current.avr === expectedMeta.avr &&
        current.triple === expectedMeta.triple
      ) {
        console.log(
          `[prefetch-toolchains] Already up to date (arduino-cli ${expectedMeta.cli}, arduino:avr ${expectedMeta.avr}, ${triple}).`,
        )
        return
      }
    } catch {
      // Re-run prefetch if bundle meta is corrupt.
    }
  }

  mkdirSync(BINARIES_DIR, { recursive: true })
  mkdirSync(BUILD_DIR, { recursive: true })

  // 1. Download and verify arduino-cli archive
  const archiveUrl = `${config.arduinoCli.baseUrl}/${target.archive}`
  const archivePath = await fetchVerified(archiveUrl, target.archive, target.sha256)

  // 2. Unpack arduino-cli binary into src-tauri/binaries/arduino-cli-<triple>[.exe]
  const unpackDir = join(BUILD_DIR, 'cli-unpack')
  rmSync(unpackDir, { recursive: true, force: true })
  mkdirSync(unpackDir, { recursive: true })

  execFileSync(tarCommand(), ['-xf', archivePath, '-C', unpackDir], { stdio: 'inherit' })
  const extractedBin = join(unpackDir, target.binaryName)
  if (!existsSync(extractedBin)) {
    throw new Error(`Expected unpacked binary not found at ${extractedBin}`)
  }
  copyFileSync(extractedBin, sidecarPath)
  if (!isWindows) {
    chmodSync(sidecarPath, 0o755)
  }
  console.log(`[prefetch-toolchains] Installed sidecar -> ${sidecarPath}`)

  // 3. Configure project-local arduino-cli directories (never touches user/system dirs)
  rmSync(ARDUINO_DATA_DIR, { recursive: true, force: true })
  mkdirSync(ARDUINO_DATA_DIR, { recursive: true })
  const stagingDir = join(BUILD_DIR, 'arduino-staging')
  const userDir = join(BUILD_DIR, 'arduino-user')
  mkdirSync(stagingDir, { recursive: true })
  mkdirSync(userDir, { recursive: true })

  const cliConfigPath = join(BUILD_DIR, 'arduino-cli.yaml')
  const cliConfigYaml = [
    'directories:',
    `  data: "${yamlPath(ARDUINO_DATA_DIR)}"`,
    `  downloads: "${yamlPath(stagingDir)}"`,
    `  user: "${yamlPath(userDir)}"`,
    'network:',
    '  connection_timeout: 60s',
    '',
  ].join('\n')
  writeFileSync(cliConfigPath, cliConfigYaml, 'utf8')

  // 4. Update index and install pinned arduino:avr core
  console.log('[prefetch-toolchains] Running arduino-cli core update-index ...')
  execFileSync(sidecarPath, ['--config-file', cliConfigPath, 'core', 'update-index'], {
    stdio: 'inherit',
  })

  const coreSpec = `${config.cores.avr.id}@${config.cores.avr.version}`
  console.log(`[prefetch-toolchains] Installing ${coreSpec} ...`)
  execFileSync(sidecarPath, ['--config-file', cliConfigPath, 'core', 'install', coreSpec], {
    stdio: 'inherit',
  })

  // 5. Remove any staging leftovers inside arduino-data and write bundle marker
  rmSync(join(ARDUINO_DATA_DIR, 'staging'), { recursive: true, force: true })
  writeFileSync(BUNDLE_META_PATH, `${JSON.stringify(expectedMeta, null, 2)}\n`, 'utf8')

  // 6. Smoke test: compile Blink fixture offline for arduino:avr:uno
  const smokeOutDir = join(BUILD_DIR, 'smoke-blink')
  rmSync(smokeOutDir, { recursive: true, force: true })
  mkdirSync(smokeOutDir, { recursive: true })
  console.log('[prefetch-toolchains] Running Blink smoke test compile ...')
  execFileSync(
    sidecarPath,
    [
      '--config-file',
      cliConfigPath,
      'compile',
      '--fqbn',
      'arduino:avr:uno',
      '--build-path',
      smokeOutDir,
      BLINK_FIXTURE_DIR,
    ],
    { stdio: 'inherit' },
  )

  packArduinoData()

  const hexPath = join(smokeOutDir, 'Blink.ino.hex')
  if (!existsSync(hexPath)) {
    throw new Error(`Smoke test did not produce expected Intel HEX at ${hexPath}`)
  }
  console.log(
    `[prefetch-toolchains] Smoke test passed! Produced ${hexPath} (${readFileSync(hexPath).length} bytes).`,
  )
}

/**
 * Packs `arduino-data` into the single resource the installer ships (ADR-076):
 * `resources/arduino-bundle/arduino-data.zip` + `cirku-bundle.json`. The app unpacks it on first
 * launch (`commands/bundle_archive.rs`). Unix permission bits go into the zip so the compiler
 * binaries stay executable. Keep the names in step with bundle_archive.rs.
 */
function packArduinoData() {
  rmSync(BUNDLE_PACK_DIR, { recursive: true, force: true })
  mkdirSync(BUNDLE_PACK_DIR, { recursive: true })
  const zipPath = join(BUNDLE_PACK_DIR, 'arduino-data.zip')
  const fd = openSync(zipPath, 'w')
  const zip = new Zip((err, chunk) => {
    if (err) throw err
    writeSync(fd, chunk)
  })
  let files = 0
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name)
      const relName = rel ? `${rel}/${name}` : name
      const st = statSync(abs) // follows symlinks: the zip holds plain copies
      if (st.isDirectory()) {
        walk(abs, relName)
      } else if (relName !== 'cirku-bundle.json') {
        const entry = new ZipDeflate(relName, { level: 6 })
        // fflate reads these from the entry, not from the options: without them the compiler is
        // unpacked without its executable bit on Linux and macOS.
        entry.os = 3
        entry.attrs = (st.mode & 0o777) << 16
        zip.add(entry)
        entry.push(readFileSync(abs), true)
        files++
      }
    }
  }
  walk(ARDUINO_DATA_DIR, '')
  zip.end()
  closeSync(fd)
  copyFileSync(BUNDLE_META_PATH, join(BUNDLE_PACK_DIR, 'cirku-bundle.json'))
  const mb = (statSync(zipPath).size / 1048576).toFixed(1)
  console.log(`[prefetch-toolchains] Packed ${files} files into arduino-data.zip (${mb} MB).`)
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Build the hal-mqtt fixture with a zig executable and a fresh cache; returns the wasm bytes. */
async function buildHalFixture(zigExe, cacheDir, outName) {
  const { buildSketch } = await import(pathToFileURL(join(HAL_SOURCE_DIR, 'build.mjs')).href)
  const outPath = join(BUILD_DIR, outName)
  rmSync(outPath, { force: true })
  const started = Date.now()
  buildSketch(HAL_FIXTURE_INO, outPath, undefined, {
    halDir: HAL_SOURCE_DIR,
    env: {
      ...process.env,
      CIRKU_WASM_CXX: '',
      CIRKU_ZIG: zigExe,
      ZIG_GLOBAL_CACHE_DIR: cacheDir,
      ZIG_LOCAL_CACHE_DIR: cacheDir,
    },
  })
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  return { bytes: readFileSync(outPath), seconds }
}

async function prefetchZig(config, triple) {
  const zig = config.zig
  const target = zig.targets[triple]
  if (!target) {
    throw new Error(`No Zig build for target triple "${triple}" in toolchains.json.`)
  }
  const expectedMeta = {
    version: zig.version,
    triple,
    sha256: target.sha256,
    keep: ZIG_KEEP,
  }
  const zigExe = join(ZIG_RESOURCE_DIR, target.binaryName)
  const current = readJson(ZIG_META_PATH)
  if (existsSync(zigExe) && JSON.stringify(current?.bundle) === JSON.stringify(expectedMeta)) {
    console.log(`[prefetch-toolchains] Already up to date (zig ${zig.version}, ${triple}).`)
    return
  }

  mkdirSync(BUILD_DIR, { recursive: true })
  const archivePath = await fetchVerified(
    `${zig.baseUrl}/${target.archive}`,
    target.archive,
    target.sha256,
  )

  // 1. Unpack the full release into build/ (kept as the reference compiler for the check below).
  const unpackDir = join(BUILD_DIR, 'zig-unpack')
  const fullRoot = join(unpackDir, target.rootDir)
  if (!existsSync(join(fullRoot, target.binaryName))) {
    rmSync(unpackDir, { recursive: true, force: true })
    mkdirSync(unpackDir, { recursive: true })
    console.log(`[prefetch-toolchains] Unpacking ${target.archive} ...`)
    execFileSync(tarCommand(), ['-xf', archivePath, '-C', unpackDir], { stdio: 'inherit' })
  }
  const fullExe = join(fullRoot, target.binaryName)
  if (!existsSync(fullExe)) throw new Error(`Expected unpacked zig at ${fullExe}`)

  // 2. Trim into src-tauri/resources/zig/.
  rmSync(ZIG_RESOURCE_DIR, { recursive: true, force: true })
  mkdirSync(ZIG_RESOURCE_DIR, { recursive: true })
  copyFileSync(fullExe, zigExe)
  if (!triple.includes('windows')) chmodSync(zigExe, 0o755)
  for (const rel of ZIG_KEEP) {
    const from = join(fullRoot, rel)
    if (!existsSync(from)) throw new Error(`Zig ${zig.version} has no ${rel}`)
    cpSync(from, join(ZIG_RESOURCE_DIR, rel), { recursive: true })
  }

  // 3. The trimmed copy must build the hal-mqtt fixture from an empty cache, byte-identical to
  //    the full release.
  const trimmedCache = join(BUILD_DIR, 'zig-cache-trimmed')
  rmSync(trimmedCache, { recursive: true, force: true })
  console.log('[prefetch-toolchains] Building the ESP32 HAL fixture with the trimmed Zig ...')
  const trimmed = await buildHalFixture(zigExe, trimmedCache, 'hal-mqtt-trimmed.wasm')
  const cached = await buildHalFixture(zigExe, trimmedCache, 'hal-mqtt-trimmed.wasm')
  console.log('[prefetch-toolchains] Building the ESP32 HAL fixture with the full Zig ...')
  const full = await buildHalFixture(
    fullExe,
    join(BUILD_DIR, 'zig-cache-full'),
    'hal-mqtt-full.wasm',
  )
  if (!trimmed.bytes.equals(full.bytes) || !cached.bytes.equals(full.bytes)) {
    throw new Error('The trimmed Zig builds a different hal-mqtt.wasm than the full Zig.')
  }
  rmSync(trimmedCache, { recursive: true, force: true })

  const sizes = {
    downloadBytes: statSync(archivePath).size,
    unpackedBytes: dirSizeBytes(fullRoot),
    trimmedBytes: dirSizeBytes(ZIG_RESOURCE_DIR),
  }
  writeFileSync(
    ZIG_META_PATH,
    `${JSON.stringify({ bundle: expectedMeta, sizes, fixtureWasmBytes: full.bytes.length }, null, 2)}\n`,
    'utf8',
  )
  console.log(
    `[prefetch-toolchains] Zig ${zig.version} ready -> ${ZIG_RESOURCE_DIR}: download ${mb(sizes.downloadBytes)}, ` +
      `unpacked ${mb(sizes.unpackedBytes)}, trimmed ${mb(sizes.trimmedBytes)}. hal-mqtt.wasm ` +
      `${full.bytes.length} bytes, first build ${trimmed.seconds} s, cached ${cached.seconds} s.`,
  )
}

async function main() {
  const config = JSON.parse(readFileSync(TOOLCHAINS_JSON_PATH, 'utf8'))
  const triple = detectTargetTriple()
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length)
  if (!only || only === 'arduino') await prefetchArduino(config, triple)
  if (only === 'zig') await prefetchZig(config, triple)
}

main().catch((err) => {
  console.error('[prefetch-toolchains] FAILED:', err)
  process.exit(1)
})
