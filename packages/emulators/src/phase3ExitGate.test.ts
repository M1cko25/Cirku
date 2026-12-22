import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { countLitOledPixels, getOledPixel, lcdRowsText } from '@cirku/parts/behaviours'
import type { PartVisualState } from '@cirku/parts/sdk'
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
import relayJson from '../../parts/src/actuators/relay_1ch/part.json'
import fanJson from '../../parts/src/actuators/fan_5v_40mm/part.json'
import solenoidJson from '../../parts/src/actuators/solenoid_lock_12v/part.json'
import benchPsuJson from '../../parts/src/power/bench_psu/part.json'
import resistorJson from '../../parts/src/basic/resistor/part.json'
import npnJson from '../../parts/src/basic/npn_2n2222/part.json'
import mosfetJson from '../../parts/src/basic/mosfet_irlz44n/part.json'
import lcdJson from '../../parts/src/displays/lcd_1602/part.json'
import lcdI2cJson from '../../parts/src/displays/lcd_1602_i2c/part.json'
import seg7Json from '../../parts/src/displays/seg7_1digit/part.json'
import tm1637Json from '../../parts/src/displays/seg7_4digit_tm1637/part.json'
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
  [
    unoJson,
    dht22Json,
    pirJson,
    oledJson,
    servoJson,
    relayJson,
    fanJson,
    solenoidJson,
    benchPsuJson,
    resistorJson,
    npnJson,
    mosfetJson,
    lcdJson,
    lcdI2cJson,
    seg7Json,
    tm1637Json,
  ].map((m) => [m.id, m as PartManifest]),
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

type WireSpec = readonly [string, string, string, string]

/**
 * Run a compiled Uno sketch next to the given parts for `sampleMs` and return every part's visual
 * state at each sample time (ms of sim time), plus what the sketch printed.
 */
function runBoardScenario(
  hex: string,
  parts: readonly PartInstance[],
  wireSpecs: readonly WireSpec[],
  sampleMs: readonly number[],
): { samples: Array<Record<string, PartVisualState>>; serialText: string } {
  const allParts: PartInstance[] = [makePart('uno-1', 'uno', 'Uno 1'), ...parts]
  const wires: Wire[] = wireSpecs.map(([fromPart, fromPin, toPart, toPin], i) => ({
    id: `w${i}`,
    from: { partInstanceId: fromPart, pinId: fromPin },
    to: { partInstanceId: toPart, pinId: toPin },
    color: '#2563eb',
    bends: [],
  }))
  const scheduler = new SimScheduler({ seed: 7, sliceNs: 1_000_000n })
  const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
  emu.loadHex(hex)
  const bridge = new AvrPartRuntimeBridge({
    emulator: emu,
    boardPartInstanceId: 'uno-1',
    parts: allParts,
    wires,
    catalog: CATALOG,
    seed: 7,
  })
  const bytes: number[] = []
  scheduler.bus.on('uart:tx', (ev) => bytes.push(ev.byte))
  scheduler.registerDevice(createAvrSimDevice(emu))
  scheduler.registerAfterSliceHook({
    id: 'scenario-bridge',
    onAfterSlice(ctx) {
      bridge.afterSlice(ctx.endNs, ctx.durationNs)
    },
  })
  const samples: Array<Record<string, PartVisualState>> = []
  let doneMs = 0
  for (const ms of sampleMs) {
    scheduler.runForSync(BigInt(ms - doneMs) * 1_000_000n)
    doneMs = ms
    samples.push(bridge.getAllVisualStates())
  }
  bridge.dispose()
  return { samples, serialText: Buffer.from(bytes).toString('utf8') }
}

function visualOf<K extends PartVisualState['kind']>(
  sample: Record<string, PartVisualState> | undefined,
  id: string,
  kind: K,
): Extract<PartVisualState, { kind: K }> {
  const v = sample?.[id]
  if (v?.kind !== kind) throw new Error(`expected a ${kind} visual for ${id}, got ${v?.kind}`)
  return v as Extract<PartVisualState, { kind: K }>
}

const R = (id: string, ohm: number) => makePart(id, 'resistor', id, { resistance: ohm })

const LCD_PARALLEL_WIRES: readonly WireSpec[] = [
  ['uno-1', 'D12', 'lcd-1', 'RS'],
  ['uno-1', 'D11', 'lcd-1', 'E'],
  ['uno-1', 'D5', 'lcd-1', 'D4'],
  ['uno-1', 'D4', 'lcd-1', 'D5'],
  ['uno-1', 'D3', 'lcd-1', 'D6'],
  ['uno-1', 'D2', 'lcd-1', 'D7'],
  ['uno-1', '5V', 'lcd-1', 'VDD'],
  ['uno-1', 'GND_1', 'lcd-1', 'VSS'],
  ['uno-1', 'GND_1', 'lcd-1', 'RW'],
  ['uno-1', '5V', 'r-led', '1'],
  ['r-led', '2', 'lcd-1', 'A'],
  ['uno-1', 'GND_1', 'lcd-1', 'K'],
]

describe('Phase 3 Exit Gate — Vendored Adafruit Libraries & Headless Real-Sketch Simulation', () => {
  it('vendors every GPL-3.0-compatible library with manifests and license files', () => {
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
    expect(manifest.libraries).toHaveLength(12)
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

  const offline = it.skipIf(!findLocalArduinoCli())

  offline(
    'LiquidCrystal (4-bit) shows "Hello, Cirku" on line 1, line 2 and a custom glyph',
    () => {
      const { hex } = compileSketchOfflineOrFallback('lcd-hello-uno')
      const { samples } = runBoardScenario(
        hex,
        [makePart('lcd-1', 'lcd_1602', 'LCD'), R('r-led', 220)],
        LCD_PARALLEL_WIRES,
        [400],
      )
      const lcd = visualOf(samples[0], 'lcd-1', 'lcd')
      expect(lcd.displayOn).toBe(true)
      expect(lcd.backlight).toBe(true)
      const lines = lcdRowsText(lcd)
      expect(lines[0]).toBe('Hello, Cirku    ')
      expect(lines[1]!.startsWith('4-bit mode')).toBe(true)
      // custom glyph 0 (heart) written at column 15 of line 2
      expect(lcd.chars[16 + 15]).toBe(0)
      expect(Array.from(lcd.cgram.slice(0, 8))).toEqual([
        0x00, 0x0a, 0x1f, 0x1f, 0x0e, 0x04, 0x00, 0x00,
      ])
    },
    60_000,
  )

  offline(
    'LiquidCrystal (8-bit) shows "Hello, Cirku" on line 1',
    () => {
      const { hex } = compileSketchOfflineOrFallback('lcd-8bit-uno')
      const wires: WireSpec[] = [
        ['uno-1', 'D12', 'lcd-1', 'RS'],
        ['uno-1', 'D11', 'lcd-1', 'E'],
        ...[9, 8, 7, 6, 5, 4, 3, 2].map((d, i): WireSpec => ['uno-1', `D${d}`, 'lcd-1', `D${i}`]),
        ['uno-1', '5V', 'lcd-1', 'VDD'],
        ['uno-1', 'GND_1', 'lcd-1', 'VSS'],
        ['uno-1', 'GND_1', 'lcd-1', 'RW'],
      ]
      const { samples } = runBoardScenario(
        hex,
        [makePart('lcd-1', 'lcd_1602', 'LCD')],
        wires,
        [400],
      )
      const lcd = visualOf(samples[0], 'lcd-1', 'lcd')
      expect(lcdRowsText(lcd)[0]).toBe('Hello, Cirku    ')
      expect(lcdRowsText(lcd)[1]!.startsWith('8-bit mode')).toBe(true)
    },
    60_000,
  )

  offline(
    'LiquidCrystal_I2C (PCF8574 at 0x27) shows "Hello, Cirku" on line 1 with the backlight on',
    () => {
      const { hex } = compileSketchOfflineOrFallback('lcd-i2c-hello-uno')
      const wires: WireSpec[] = [
        ['uno-1', '5V', 'lcd-1', 'VCC'],
        ['uno-1', 'GND_1', 'lcd-1', 'GND'],
        ['uno-1', 'A4', 'lcd-1', 'SDA'],
        ['uno-1', 'A5', 'lcd-1', 'SCL'],
      ]
      const { samples } = runBoardScenario(
        hex,
        [makePart('lcd-1', 'lcd_1602_i2c', 'LCD', { i2c_address: '0x27' })],
        wires,
        [600],
      )
      const lcd = visualOf(samples[0], 'lcd-1', 'lcd')
      expect(lcd.displayOn).toBe(true)
      expect(lcd.backlight).toBe(true)
      expect(lcdRowsText(lcd)[0]).toBe('Hello, Cirku    ')
      expect(lcdRowsText(lcd)[1]!.startsWith('I2C backpack')).toBe(true)
    },
    60_000,
  )

  offline(
    'TM1637Display bit-banged on CLK/DIO shows 1234 with the colon at brightness 5',
    () => {
      const { hex } = compileSketchOfflineOrFallback('tm1637-uno')
      const wires: WireSpec[] = [
        ['uno-1', 'D2', 'tm-1', 'CLK'],
        ['uno-1', 'D3', 'tm-1', 'DIO'],
        ['uno-1', '5V', 'tm-1', 'VCC'],
        ['uno-1', 'GND_1', 'tm-1', 'GND'],
      ]
      const { samples } = runBoardScenario(
        hex,
        [makePart('tm-1', 'seg7_4digit_tm1637', 'TM1637')],
        wires,
        [400],
      )
      const d = visualOf(samples[0], 'tm-1', 'seg7')
      expect(d.on).toBe(true)
      // 1 2 3 4 with the colon (dp bit of digit 2) lit
      expect(Array.from(d.segments)).toEqual([0x06, 0x5b | 0x80, 0x4f, 0x66])
      expect(d.colon).toBe(true)
      expect(d.brightness).toBeGreaterThan(0.4)
    },
    60_000,
  )

  offline(
    'a 1-digit 7-segment display counts 0..9 through its segment resistors',
    () => {
      const { hex } = compileSketchOfflineOrFallback('seg7-count-uno')
      const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']
      const parts: PartInstance[] = [makePart('seg-1', 'seg7_1digit', '7-seg')]
      const wires: WireSpec[] = [['uno-1', 'GND_1', 'seg-1', 'COM1']]
      names.forEach((seg, i) => {
        parts.push(R(`r-${seg}`, 330))
        wires.push(['uno-1', `D${2 + i}`, `r-${seg}`, '1'], [`r-${seg}`, '2', 'seg-1', seg])
      })
      const times = [50, 150, 250, 350, 450, 550, 650, 750, 850, 950]
      const { samples } = runBoardScenario(hex, parts, wires, times)
      const expected = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f]
      const seen = samples.map((s) => visualOf(s, 'seg-1', 'seg7').segments[0])
      expect(seen).toEqual(expected)
    },
    60_000,
  )

  offline(
    'a 5 V fan spins through an NPN transistor and through a MOSFET driven by D9, and straight from 5 V',
    () => {
      const { hex } = compileSketchOfflineOrFallback('fan-switch-uno')
      const sampleMs = [150, 1500]

      const npn = runBoardScenario(
        hex,
        [
          makePart('fan-1', 'fan_5v_40mm', 'Fan'),
          makePart('q-1', 'npn_2n2222', 'Q1'),
          R('r-b', 1000),
        ],
        [
          ['uno-1', 'D9', 'r-b', '1'],
          ['r-b', '2', 'q-1', 'B'],
          ['uno-1', 'GND_1', 'q-1', 'E'],
          ['uno-1', '5V', 'fan-1', 'positive'],
          ['fan-1', 'negative', 'q-1', 'C'],
        ],
        sampleMs,
      )
      expect(visualOf(npn.samples[0], 'fan-1', 'motor').speed).toBe(0)
      expect(visualOf(npn.samples[1], 'fan-1', 'motor').speed).toBeGreaterThan(0.9)
      expect(visualOf(npn.samples[1], 'fan-1', 'motor').rpm).toBeGreaterThan(5000)

      const mosfet = runBoardScenario(
        hex,
        [makePart('fan-1', 'fan_5v_40mm', 'Fan'), makePart('q-1', 'mosfet_irlz44n', 'Q1')],
        [
          ['uno-1', 'D9', 'q-1', 'G'],
          ['uno-1', 'GND_1', 'q-1', 'S'],
          ['uno-1', '5V', 'fan-1', 'positive'],
          ['fan-1', 'negative', 'q-1', 'D'],
        ],
        sampleMs,
      )
      expect(visualOf(mosfet.samples[0], 'fan-1', 'motor').speed).toBe(0)
      expect(visualOf(mosfet.samples[1], 'fan-1', 'motor').speed).toBeGreaterThan(0.9)

      const direct = runBoardScenario(
        hex,
        [makePart('fan-1', 'fan_5v_40mm', 'Fan')],
        [
          ['uno-1', '5V', 'fan-1', 'positive'],
          ['uno-1', 'GND_1', 'fan-1', 'negative'],
        ],
        sampleMs,
      )
      expect(visualOf(direct.samples[0], 'fan-1', 'motor').speed).toBeGreaterThan(0.2)
      expect(visualOf(direct.samples[1], 'fan-1', 'motor').speed).toBeGreaterThan(0.9)
    },
    60_000,
  )

  offline(
    'a solenoid lock retracts when a relay switches 12 V to it',
    () => {
      const { hex } = compileSketchOfflineOrFallback('relay-solenoid-uno')
      const { samples } = runBoardScenario(
        hex,
        [
          makePart('relay-1', 'relay_1ch', 'Relay'),
          makePart('lock-1', 'solenoid_lock_12v', 'Lock'),
          makePart('psu-1', 'bench_psu', 'PSU', { v_set: 12, i_limit: 2 }),
        ],
        [
          ['uno-1', '5V', 'relay-1', 'VCC'],
          ['uno-1', 'GND_1', 'relay-1', 'GND'],
          ['uno-1', 'D7', 'relay-1', 'IN'],
          ['psu-1', 'positive', 'relay-1', 'NO'],
          ['psu-1', 'negative', 'uno-1', 'GND_1'],
          ['relay-1', 'COM', 'lock-1', 'positive'],
          ['lock-1', 'negative', 'uno-1', 'GND_1'],
        ],
        [150, 1000],
      )
      const before = visualOf(samples[0], 'lock-1', 'solenoid')
      const after = visualOf(samples[1], 'lock-1', 'solenoid')
      expect(before.retracted).toBe(false)
      expect(before.position).toBe(0)
      expect(after.retracted).toBe(true)
      expect(after.position).toBe(1)
      expect(after.volts).toBeGreaterThan(11)
    },
    60_000,
  )
})
