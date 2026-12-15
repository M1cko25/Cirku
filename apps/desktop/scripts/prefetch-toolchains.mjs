#!/usr/bin/env node
/**
 * Build-time prefetch for Cirku's bundled Arduino toolchain (ADR-009, bundle-arduino-toolchain skill).
 * Downloads the pinned `arduino-cli` sidecar binary into `src-tauri/binaries/` and installs the
 * pinned `arduino:avr` core into `src-tauri/resources/arduino-data/` (both git-ignored).
 * NEVER installs anything system-wide.
 */

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DESKTOP_DIR = resolve(__dirname, '..')
const TOOLCHAINS_JSON_PATH = join(DESKTOP_DIR, 'toolchains.json')
const BINARIES_DIR = join(DESKTOP_DIR, 'src-tauri', 'binaries')
const ARDUINO_DATA_DIR = join(DESKTOP_DIR, 'src-tauri', 'resources', 'arduino-data')
const BUILD_DIR = join(DESKTOP_DIR, 'build')
const BUNDLE_META_PATH = join(ARDUINO_DATA_DIR, 'cirku-bundle.json')
const BLINK_FIXTURE_DIR = join(DESKTOP_DIR, 'fixtures', 'Blink')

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

function yamlPath(p) {
  return p.replace(/\\/g, '/')
}

async function main() {
  const config = JSON.parse(readFileSync(TOOLCHAINS_JSON_PATH, 'utf8'))
  const triple = detectTargetTriple()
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
  const archivePath = join(BUILD_DIR, target.archive)
  if (!existsSync(archivePath) || sha256File(archivePath) !== target.sha256) {
    console.log(`[prefetch-toolchains] Downloading ${archiveUrl} ...`)
    await downloadFile(archiveUrl, archivePath)
  }

  const actualSha = sha256File(archivePath)
  if (actualSha !== target.sha256) {
    rmSync(archivePath, { force: true })
    throw new Error(
      `SHA-256 mismatch for ${target.archive}: expected ${target.sha256}, got ${actualSha}`,
    )
  }
  console.log(`[prefetch-toolchains] Verified SHA-256 for ${target.archive}`)

  // 2. Unpack arduino-cli binary into src-tauri/binaries/arduino-cli-<triple>[.exe]
  const unpackDir = join(BUILD_DIR, 'cli-unpack')
  rmSync(unpackDir, { recursive: true, force: true })
  mkdirSync(unpackDir, { recursive: true })

  execFileSync('tar', ['-xf', archivePath, '-C', unpackDir], { stdio: 'inherit' })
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

  const hexPath = join(smokeOutDir, 'Blink.ino.hex')
  if (!existsSync(hexPath)) {
    throw new Error(`Smoke test did not produce expected Intel HEX at ${hexPath}`)
  }
  console.log(
    `[prefetch-toolchains] Smoke test passed! Produced ${hexPath} (${readFileSync(hexPath).length} bytes).`,
  )
}

main().catch((err) => {
  console.error('[prefetch-toolchains] FAILED:', err)
  process.exit(1)
})
