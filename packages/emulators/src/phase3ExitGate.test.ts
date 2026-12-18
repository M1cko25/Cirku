import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { countLitOledPixels, getOledPixel } from '@cirku/parts/behaviours'
import type { PartManifest } from '@cirku/parts/types'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import {
  createDefaultDemoWalkingPerson,
  DayNightCycle,
  EnvironmentModel,
  SimScheduler,
  WorldSimulation,
} from '@cirku/sim-core'
import unoJson from '../../parts/src/boards/uno/part.json'
import dht22Json from '../../parts/src/sensors/dht22/part.json'
import pirJson from '../../parts/src/sensors/pir_hcsr501/part.json'
import oledJson from '../../parts/src/displays/oled_096_i2c/part.json'
import servoJson from '../../parts/src/actuators/servo_sg90/part.json'
import { AvrEmulator, AvrPartRuntimeBridge, createAvrSimDevice } from './index'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '../../..')
const FIXTURES_DIR = join(__dirname, 'fixtures')
const VENDORED_LIBS_DIR = join(
  REPO_ROOT,
  'apps',
  'desktop',
  'src-tauri',
  'resources',
  'arduino-libraries',
)
const ARDUINO_DATA_DIR = join(
  REPO_ROOT,
  'apps',
  'desktop',
  'src-tauri',
  'resources',
  'arduino-data',
)
const BINARIES_DIR = join(REPO_ROOT, 'apps', 'desktop', 'src-tauri', 'binaries')

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, dht22Json, pirJson, oledJson, servoJson].map((m) => [m.id, m as PartManifest]),
)

function findLocalArduinoCli(): string | null {
  if (!existsSync(BINARIES_DIR) || !existsSync(join(ARDUINO_DATA_DIR, 'cirku-bundle.json'))) {
    return null
  }
  const candidates =
    process.platform === 'win32'
      ? ['arduino-cli-x86_64-pc-windows-msvc.exe', 'arduino-cli-aarch64-pc-windows-msvc.exe']
      : process.platform === 'darwin'
        ? ['arduino-cli-aarch64-apple-darwin', 'arduino-cli-x86_64-apple-darwin']
        : ['arduino-cli-x86_64-unknown-linux-gnu', 'arduino-cli-aarch64-unknown-linux-gnu']
  for (const name of candidates) {
    const p = join(BINARIES_DIR, name)
    if (existsSync(p)) return p
  }
  return null
}

function compileSketchOfflineOrFallback(sketchName: string): {
  hex: string
  compiledLiveOffline: boolean
} {
  const cli = findLocalArduinoCli()
  const prebuiltPath = join(FIXTURES_DIR, `${sketchName}.hex`)
  if (!cli) {
    return {
      hex: readFileSync(prebuiltPath, 'utf8'),
      compiledLiveOffline: false,
    }
  }

  const scratchRoot = join(REPO_ROOT, 'apps', 'desktop', 'build', 'vitest-offline', sketchName)
  const emptyUser = join(scratchRoot, 'empty-user')
  const outDir = join(scratchRoot, 'out')
  rmSync(scratchRoot, { recursive: true, force: true })
  mkdirSync(emptyUser, { recursive: true })
  mkdirSync(outDir, { recursive: true })

  const yamlPath = (p: string) => p.replace(/\\/g, '/')
  const cfgPath = join(scratchRoot, 'arduino-cli.yaml')
  writeFileSync(
    cfgPath,
    [
      'directories:',
      `  data: "${yamlPath(ARDUINO_DATA_DIR)}"`,
      `  downloads: "${yamlPath(join(emptyUser, 'downloads'))}"`,
      `  user: "${yamlPath(emptyUser)}"`,
      '',
    ].join('\n'),
    'utf8',
  )

  const sketchDir = join(FIXTURES_DIR, sketchName)
  execFileSync(
    cli,
    [
      '--config-file',
      cfgPath,
      'compile',
      '--fqbn',
      'arduino:avr:uno',
      '--libraries',
      VENDORED_LIBS_DIR,
      '--build-path',
      outDir,
      sketchDir,
    ],
    { stdio: 'pipe' },
  )

  const hexPath = join(outDir, `${sketchName}.ino.hex`)
  return {
    hex: readFileSync(hexPath, 'utf8'),
    compiledLiveOffline: true,
  }
}

function makePart(
  id: string,
  partId: string,
  name: string,
  properties: Record<string, unknown> = {},
  position: [number, number, number] = [0, 0, 0],
): PartInstance {
  return {
    id,
    partId,
    name,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties,
    pinLabels: {},
  }
}

function runPirDht22Scenario(hex: string, seed: number): { serialText: string; lines: string[] } {
  const env = new EnvironmentModel({
    seed,
    global: { humidityPct: 58, lightLux: 200, soilMoisture: 0.4 },
  })
  // Accelerated diurnal cycle: 4 s = 24 hours; starts at 03:00 (16°C), peaks at 15:00 (28°C) at t = 2.0 s
  const dayNight = new DayNightCycle({
    startHour: 3,
    dayLengthSimSeconds: 4,
    minTemperatureC: 16,
    maxTemperatureC: 28,
    peakTemperatureHour: 15,
  })
  const person = createDefaultDemoWalkingPerson({
    waypoints: [
      [-2.0, 0, 1.0],
      [2.0, 0, 1.0],
    ],
    speedMps: 2.0,
    loopMode: 'once',
  })
  const world = new WorldSimulation({
    environment: env,
    dayNight,
    people: [person],
  })

  const parts: PartInstance[] = [
    makePart('uno-1', 'uno', 'Uno 1'),
    makePart('dht-1', 'dht22', 'DHT22 1', { model: 'DHT22' }, [0, 0.5, 0]),
    makePart(
      'pir-1',
      'pir_hcsr501',
      'PIR 1',
      { delay_s: 0.35, retrigger: false, range_m: 3.0, fov_deg: 60 },
      [0, 0.8, 0],
    ),
  ]
  const wires: Wire[] = [
    {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: '5V' },
      to: { partInstanceId: 'dht-1', pinId: 'VCC' },
      color: '#e5484d',
      bends: [],
    },
    {
      id: 'w2',
      from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      to: { partInstanceId: 'dht-1', pinId: 'GND' },
      color: '#18181b',
      bends: [],
    },
    {
      id: 'w3',
      from: { partInstanceId: 'uno-1', pinId: 'D2' },
      to: { partInstanceId: 'dht-1', pinId: 'DATA' },
      color: '#eab308',
      bends: [],
    },
    {
      id: 'w4',
      from: { partInstanceId: 'uno-1', pinId: 'IOREF' },
      to: { partInstanceId: 'pir-1', pinId: 'VCC' },
      color: '#e5484d',
      bends: [],
    },
    {
      id: 'w5',
      from: { partInstanceId: 'uno-1', pinId: 'GND_2' },
      to: { partInstanceId: 'pir-1', pinId: 'GND' },
      color: '#18181b',
      bends: [],
    },
    {
      id: 'w6',
      from: { partInstanceId: 'pir-1', pinId: 'OUT' },
      to: { partInstanceId: 'uno-1', pinId: 'D3' },
      color: '#2563eb',
      bends: [],
    },
  ]

  const scheduler = new SimScheduler({ seed, sliceNs: 1_000_000n })
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
  emu.loadHex(hex)

  const bridge = new AvrPartRuntimeBridge({
    emulator: emu,
    boardPartInstanceId: 'uno-1',
    parts,
    wires,
    catalog: CATALOG,
    world,
    seed,
  })

  const bytes: number[] = []
  scheduler.bus.on('uart:tx', (ev) => {
    bytes.push(ev.byte)
  })

  scheduler.registerDevice(createAvrSimDevice(emu))
  scheduler.registerAfterSliceHook({
    id: 'world-parts-bridge',
    onAfterSlice(ctx) {
      bridge.afterSlice(ctx.endNs, ctx.durationNs)
    },
  })

  // Run 2.2 s of virtual time (covers midnight 03:00 -> person crossing at t=1.0s -> peak 15:00 at t=2.0s)
  scheduler.runForSync(2_200_000_000n)
  bridge.dispose()

  const serialText = Buffer.from(bytes).toString('utf8').replace(/\r\n/g, '\n')
  const lines = serialText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  return { serialText, lines }
}

function runSsd1306Scenario(hex: string, seed: number) {
  const parts: PartInstance[] = [
    makePart('uno-1', 'uno', 'Uno 1'),
    makePart('oled-1', 'oled_096_i2c', 'OLED 1', { i2c_address: '0x3C', width: 128, height: 64 }),
  ]
  const wires: Wire[] = [
    {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: '5V' },
      to: { partInstanceId: 'oled-1', pinId: 'VCC' },
      color: '#e5484d',
      bends: [],
    },
    {
      id: 'w2',
      from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      to: { partInstanceId: 'oled-1', pinId: 'GND' },
      color: '#18181b',
      bends: [],
    },
    {
      id: 'w3',
      from: { partInstanceId: 'uno-1', pinId: 'A4' },
      to: { partInstanceId: 'oled-1', pinId: 'SDA' },
      color: '#2563eb',
      bends: [],
    },
    {
      id: 'w4',
      from: { partInstanceId: 'uno-1', pinId: 'A5' },
      to: { partInstanceId: 'oled-1', pinId: 'SCL' },
      color: '#eab308',
      bends: [],
    },
  ]

  const scheduler = new SimScheduler({ seed, sliceNs: 1_000_000n })
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
  emu.loadHex(hex)

  const bridge = new AvrPartRuntimeBridge({
    emulator: emu,
    boardPartInstanceId: 'uno-1',
    parts,
    wires,
    catalog: CATALOG,
    seed,
  })

  const bytes: number[] = []
  scheduler.bus.on('uart:tx', (ev) => bytes.push(ev.byte))

  scheduler.registerDevice(createAvrSimDevice(emu))
  scheduler.registerAfterSliceHook({
    id: 'oled-bridge',
    onAfterSlice(ctx) {
      bridge.afterSlice(ctx.endNs, ctx.durationNs)
    },
  })

  scheduler.runForSync(150_000_000n)
  const oledVisual = bridge.getVisualState('oled-1')
  bridge.dispose()

  return {
    serialText: Buffer.from(bytes).toString('utf8').replace(/\r\n/g, '\n'),
    oledVisual,
  }
}

/** Uno + SG90 servo on D9: the horn angle sampled at the given sim times (ms). */
function runServoScenario(hex: string, sampleMs: number[]) {
  const parts: PartInstance[] = [
    makePart('uno-1', 'uno', 'Uno 1'),
    makePart('servo-1', 'servo_sg90', 'Servo 1'),
  ]
  const wire = (id: string, a: string, b: string): Wire => ({
    id,
    from: { partInstanceId: 'uno-1', pinId: a },
    to: { partInstanceId: 'servo-1', pinId: b },
    color: '#2563eb',
    bends: [],
  })
  const wires: Wire[] = [
    wire('w1', '5V', 'VCC'),
    wire('w2', 'GND_1', 'GND'),
    wire('w3', 'D9', 'SIG'),
  ]

  const scheduler = new SimScheduler({ seed: 7, sliceNs: 1_000_000n })
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
  emu.loadHex(hex)
  const bridge = new AvrPartRuntimeBridge({
    emulator: emu,
    boardPartInstanceId: 'uno-1',
    parts,
    wires,
    catalog: CATALOG,
    seed: 7,
  })
  const bytes: number[] = []
  scheduler.bus.on('uart:tx', (ev) => bytes.push(ev.byte))
  scheduler.registerDevice(createAvrSimDevice(emu))
  scheduler.registerAfterSliceHook({
    id: 'servo-bridge',
    onAfterSlice(ctx) {
      bridge.afterSlice(ctx.endNs, ctx.durationNs)
    },
  })
  const angles: number[] = []
  let doneMs = 0
  for (const ms of sampleMs) {
    scheduler.runForSync(BigInt(ms - doneMs) * 1_000_000n)
    doneMs = ms
    const v = bridge.getVisualState('servo-1') as { angleDeg?: number } | undefined
    angles.push(v?.angleDeg ?? Number.NaN)
  }
  bridge.dispose()
  return { angles, serialText: Buffer.from(bytes).toString('utf8') }
}

describe('Phase 3 Exit Gate — Vendored Adafruit Libraries & Headless Real-Sketch Simulation', () => {
  it('vendors all 5 GPL-3.0-compatible Adafruit libraries with manifests and license files', () => {
    const manifestPath = join(VENDORED_LIBS_DIR, 'VENDORED_LIBRARIES.json')
    expect(existsSync(manifestPath)).toBe(true)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      libraries: Array<{
        dir: string
        name: string
        version: string
        license: string
        licenseFile: string
        gpl3Compatible: boolean
      }>
    }
    expect(manifest.libraries).toHaveLength(8)
    for (const lib of manifest.libraries) {
      expect(lib.gpl3Compatible).toBe(true)
      const dirPath = join(VENDORED_LIBS_DIR, lib.dir)
      expect(existsSync(join(dirPath, 'library.properties'))).toBe(true)
      expect(existsSync(join(dirPath, lib.licenseFile))).toBe(true)
      const props = readFileSync(join(dirPath, 'library.properties'), 'utf8')
      expect(props).toContain(`version=${lib.version}`)
    }
  })

  it('runs real Adafruit DHT22 + PIR sketch on Uno against walking person and day/night cycle deterministically', () => {
    const { hex } = compileSketchOfflineOrFallback('phase3-pir-dht22-uno')

    const runA = runPirDht22Scenario(hex, 42)
    const runB = runPirDht22Scenario(hex, 42)

    // Strict determinism: same seed -> byte-for-byte identical Serial output
    expect(runA.serialText).toBe(runB.serialText)
    expect(runA.lines[0]).toBe('READY')
    expect(runA.serialText).not.toContain('DHT_ERR')

    const parsedReadings = runA.lines
      .map((line) => /^T=(-?\d+\.\d+) H=(\d+\.\d+) PIR=([01])$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => ({
        tempC: Number(m[1]),
        humPct: Number(m[2]),
        pir: Number(m[3]),
      }))

    expect(parsedReadings.length).toBeGreaterThanOrEqual(7)

    // Humidity matches EnvironmentModel (58.0 % RH)
    for (const r of parsedReadings) {
      expect(r.humPct).toBeCloseTo(58.0, 1)
    }

    // PIR starts 0 (person outside cone), trips to 1 when person walks past, then drops back to 0
    expect(parsedReadings[0]!.pir).toBe(0)
    expect(parsedReadings.some((r) => r.pir === 1)).toBe(true)
    expect(parsedReadings[parsedReadings.length - 1]!.pir).toBe(0)

    // DHT22 temperature rises smoothly across the day/night cycle (03:00 ~16°C -> 15:00 ~28°C)
    const firstTemp = parsedReadings[0]!.tempC
    const maxTemp = Math.max(...parsedReadings.map((r) => r.tempC))
    expect(firstTemp).toBeLessThan(18.5)
    expect(maxTemp).toBeGreaterThan(26.0)
    expect(maxTemp - firstTemp).toBeGreaterThan(8.0)
  }, 30_000)

  it('runs real Adafruit SSD1306 sketch on Uno over hardware TWI and renders pixels into 128x64 framebuffer', () => {
    const { hex } = compileSketchOfflineOrFallback('phase3-ssd1306-uno')

    const runA = runSsd1306Scenario(hex, 7)
    const runB = runSsd1306Scenario(hex, 7)

    expect(runA.serialText).toContain('OLED_OK')
    expect(runA.oledVisual?.kind).toBe('oled')
    expect(runB.oledVisual?.kind).toBe('oled')
    if (runA.oledVisual?.kind !== 'oled' || runB.oledVisual?.kind !== 'oled') return

    expect(runA.oledVisual.displayOn).toBe(true)
    expect(runA.oledVisual.width).toBe(128)
    expect(runA.oledVisual.height).toBe(64)
    // Deterministic framebuffer across repeated runs
    expect(runA.oledVisual.framebuffer).toEqual(runB.oledVisual.framebuffer)

    // Verify fillRect(4, 4, 24, 16, SSD1306_WHITE) corners & exterior
    expect(getOledPixel(runA.oledVisual.framebuffer, 4, 4)).toBe(true)
    expect(getOledPixel(runA.oledVisual.framebuffer, 27, 19)).toBe(true)
    expect(getOledPixel(runA.oledVisual.framebuffer, 0, 0)).toBe(false)
    expect(getOledPixel(runA.oledVisual.framebuffer, 28, 19)).toBe(false)

    // 384 pixels from fillRect + "CIRKU" text glyphs -> well over 440 lit pixels
    expect(countLitOledPixels(runA.oledVisual.framebuffer)).toBeGreaterThan(440)
  }, 30_000)
  it.skipIf(!findLocalArduinoCli())(
    'compiles the bundled Servo, LiquidCrystal and Stepper libraries offline and the servo follows servo.write()',
    () => {
      const { hex, compiledLiveOffline } = compileSketchOfflineOrFallback('servo-lcd-stepper-uno')
      expect(compiledLiveOffline).toBe(true)
      // write(0) at ~0 s, write(90) at ~0.5 s, write(180) at ~1.0 s
      const { angles, serialText } = runServoScenario(hex, [450, 950, 1450])
      expect(serialText).toContain('READY')
      expect(serialText).toContain('ANGLE=90')
      expect(angles[0]).toBeLessThan(10)
      expect(Math.abs(angles[1]! - 90)).toBeLessThan(10)
      expect(angles[2]).toBeGreaterThan(170)
    },
    60_000,
  )
})
