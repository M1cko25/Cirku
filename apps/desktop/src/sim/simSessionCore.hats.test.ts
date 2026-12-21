// @vitest-environment node
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import type { MotorVisualState, NeoPixelVisualState, RelayBankVisualState } from '@cirku/parts/sdk'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig, SimWorldInput } from './simTypes'

/*
 * 9.14 exit gate through the session core (headless): a Pi 4 with a Sense HAT on its header runs a
 * Python script that shows the room temperature on the LED matrix and follows the world when the
 * temperature changes; the joystick reaches the script; the 3-relay HAT switches a lamp; the motor
 * HAT turns a DC motor through the adafruit_motorkit stand-in. Each Pi boots Pyodide (a few
 * seconds of wall time), hence the long timeouts.
 */

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
    ...extra,
  } as PartInstance
}

let wireSeq = 0
function wire(a: string, ap: string, b: string, bp: string): Wire {
  return {
    id: `w${++wireSeq}`,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#22aa55',
    bends: [],
  }
}

function mountedHat(id: string, partId: string, rotation?: [number, number, number, number]) {
  const host = { transform: { ...IDENTITY_TRANSFORM, ...(rotation ? { rotation } : {}) } }
  const offer = findMountOffer('pi4b', 'pi_40pin', partCatalog)!
  return part(id, partId, {
    transform: mountedTransform(host, offer),
    mount: { hostId: 'pi', header: 'pi_40pin' },
  })
}

function piPart(rotation?: [number, number, number, number]) {
  return part('pi', 'pi4b', {
    transform: { ...IDENTITY_TRANSFORM, ...(rotation ? { rotation } : {}) },
  })
}

function config(parts: PartInstance[], wires: Wire[], python: string): SimSessionConfig {
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 3,
    parts,
    wires,
    contacts: [],
    manifests,
    boards: [{ id: 'pi', partId: 'pi4b', mcu: 'pi', hex: '', python }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 21, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

interface Run {
  core: SimSessionCore
  stdout: () => string
  visuals: () => Record<string, unknown>
  leds: () => Record<string, number>
  step: (ms: number) => void
}

async function start(cfg: SimSessionConfig): Promise<Run> {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  await core.bootGuests()
  cores.push(core)
  let out = ''
  let visuals: Record<string, unknown> = {}
  let leds: Record<string, number> = {}
  const step = (ms: number) => {
    for (let i = 0; i < ms / 50; i++) {
      core.stepSlices(50)
      const snap = core.takeSnapshot()
      if (snap.visuals) visuals = snap.visuals
      leds = snap.leds ?? leds
      for (const u of snap.uart) {
        if (u.boardId === 'pi') out += String.fromCharCode(...u.bytes)
      }
    }
  }
  return { core, stdout: () => out, visuals: () => visuals, leds: () => leds, step }
}

// ------------------------------------------------------------------ Sense HAT

const DIGITS: Readonly<Record<string, string>> = {
  '0': '3e5149453e',
  '1': '00427f4000',
  '2': '4261514946',
  '3': '2141454b31',
}

/** Which pixels `show_letter(digit)` lights: the 5x7 glyph at columns 2..6, rows 0..6. */
function glyphMask(digit: string): string {
  const cols = DIGITS[digit]!.match(/../g)!.map((h) => parseInt(h, 16))
  let mask = ''
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const gx = x - 2
      mask += gx >= 0 && gx < 5 && y < 7 && (cols[gx]! >> y) & 1 ? '#' : '.'
    }
  }
  return mask
}

function lit(visual: unknown): string {
  const v = visual as NeoPixelVisualState | undefined
  if (!v) return ''
  let mask = ''
  for (let i = 0; i < 64; i++) mask += v.pixelsRgb[i * 3]! > 0 ? '#' : '.'
  return mask
}

const SHOW_TEMPERATURE = `
from sense_hat import SenseHat
import time

sense = SenseHat()
while True:
    t = round(sense.get_temperature())
    print("temp", t)
    for digit in str(t):
        sense.show_letter(digit, [255, 0, 0])
        time.sleep(0.5)
`

function senseProject(python: string, rotation?: [number, number, number, number]) {
  return config([piPart(rotation), mountedHat('sense', 'hat_sense', rotation)], [], python)
}

function world(temperatureC: number, humidityPct = 50): SimWorldInput {
  return {
    environment: { temperatureC, humidityPct, lightLux: 300 },
    scene: { models: [] },
  } as unknown as SimWorldInput
}

describe('Pi 4 with a Sense HAT (9.14 exit gate)', () => {
  it('shows the room temperature on the LED matrix and follows the world', async () => {
    const run = await start(senseProject(SHOW_TEMPERATURE))
    const seen = new Set<string>()
    const watch = (ms: number) => {
      for (let i = 0; i < ms / 100; i++) {
        run.step(100)
        seen.add(lit(run.visuals().sense))
      }
    }
    watch(4000)
    expect(run.stdout()).toContain('temp 21')
    // "21": the matrix showed a 2 and a 1 (and nothing else lit)
    expect(seen.has(glyphMask('2'))).toBe(true)
    expect(seen.has(glyphMask('1'))).toBe(true)
    expect(seen.has(glyphMask('3'))).toBe(false)

    // The room warms up to 30 degrees: the script shows "30" next
    run.core.syncWorld(world(30))
    seen.clear()
    watch(4000)
    expect(run.stdout()).toContain('temp 30')
    expect(seen.has(glyphMask('3'))).toBe(true)
    expect(seen.has(glyphMask('0'))).toBe(true)
    expect(seen.has(glyphMask('2'))).toBe(false)
  }, 180_000)

  it('reads humidity, pressure, acceleration and orientation like the real library', async () => {
    const run = await start(
      senseProject(`
from sense_hat import SenseHat
s = SenseHat()
print("hum %.1f temp %.1f press %.2f" % (s.get_humidity(), s.get_temperature(), s.get_pressure()))
a = s.get_accelerometer_raw()
print("accel %.2f %.2f %.2f" % (a['x'], a['y'], a['z']))
o = s.get_orientation()
print("orient %.0f %.0f %.0f" % (o['pitch'], o['roll'], o['yaw']))
print("pixel", s.get_pixel(0, 0))
s.set_pixel(1, 2, 255, 128, 0)
print("pixel", s.get_pixel(1, 2))
s.clear()
print("done")
`),
    )
    run.step(1500)
    const out = run.stdout()
    expect(out).toContain('hum 50.0 temp 21.0 press 1013.25')
    expect(out).toContain('accel 0.00 0.00 1.00')
    expect(out).toContain('orient 0 0 0')
    expect(out).toContain('pixel [0, 0, 0]')
    expect(out).toContain('pixel [248, 128, 0]')
    expect(out).toContain('done')
  }, 120_000)

  it('the IMU follows how the Pi is placed: turned on its side it reads roll 90', async () => {
    const s = Math.SQRT1_2
    const run = await start(
      senseProject(
        `
from sense_hat import SenseHat
s = SenseHat()
o = s.get_orientation()
a = s.get_accelerometer_raw()
print("orient %.0f %.0f" % (o['pitch'], o['roll']), "ay %.2f" % a['y'])
`,
        [s, 0, 0, s],
      ),
    )
    run.step(1500)
    expect(run.stdout()).toContain('orient 0 90 ay 1.00')
  }, 120_000)

  it('joystick presses reach the script as events', async () => {
    const run = await start(
      senseProject(`
from sense_hat import SenseHat
sense = SenseHat()
for i in range(3):
    event = sense.stick.wait_for_event()
    print("EVENT", event.direction, event.action)
`),
    )
    run.step(800)
    run.core.setKeypadKeyPressed('sense', 'UP', true)
    run.step(300)
    run.core.setKeypadKeyPressed('sense', 'UP', false)
    run.step(300)
    run.core.setKeypadKeyPressed('sense', 'ENTER', true)
    run.step(300)
    const out = run.stdout()
    expect(out).toContain('EVENT up pressed')
    expect(out).toContain('EVENT up released')
    expect(out).toContain('EVENT middle pressed')
  }, 120_000)

  it('a HAT that is not mounted is not found', async () => {
    // A HAT that is not mounted joins no pins: the library cannot find the matrix controller.
    const cfg = config(
      [piPart(), part('sense', 'hat_sense')],
      [],
      `
from sense_hat import SenseHat
try:
    SenseHat()
except OSError as e:
    print("ERR", e)
`,
    )
    const run = await start(cfg)
    run.step(1500)
    expect(run.stdout()).toContain('ERR Cannot detect RPi-Sense FB device')
  }, 120_000)
})

// ------------------------------------------------------------------ relay HAT

describe('Pi 4 with the 3-relay HAT (9.14)', () => {
  it('BCM 26 low closes K1 and lights a lamp wired to its terminal; K2 and K3 stay off', async () => {
    const parts = [
      piPart(),
      mountedHat('relay', 'hat_relay_3ch'),
      part('led', 'led_5mm'),
      part('r', 'resistor', { properties: { resistance: 330 } }),
    ]
    const wires = [
      wire('relay', 'K1_COM', 'pi', '5V_2'),
      wire('relay', 'K1_NO', 'r', '1'),
      wire('r', '2', 'led', 'anode'),
      wire('led', 'cathode', 'pi', 'GND_2'),
    ]
    const run = await start(
      config(
        parts,
        wires,
        `
import RPi.GPIO as GPIO
import time
GPIO.setmode(GPIO.BCM)
for pin in (26, 20, 21):
    GPIO.setup(pin, GPIO.OUT, initial=GPIO.HIGH)
print("off")
time.sleep(1)
GPIO.output(26, GPIO.LOW)
print("K1 on")
time.sleep(1)
GPIO.output(26, GPIO.HIGH)
print("K1 off")
time.sleep(1)
`,
      ),
    )
    const bank = () => (run.visuals().relay as RelayBankVisualState | undefined)?.energized
    run.step(700)
    expect(run.stdout()).toContain('off')
    expect(bank()).toEqual([false, false, false])
    expect(run.leds().led ?? 0).toBe(0)
    run.step(1000)
    expect(run.stdout()).toContain('K1 on')
    expect(bank()).toEqual([true, false, false])
    expect(run.leds().led).toBeGreaterThan(0)
    run.step(1000)
    expect(run.stdout()).toContain('K1 off')
    expect(bank()).toEqual([false, false, false])
    expect(run.leds().led ?? 0).toBe(0)
  }, 120_000)
})

// ------------------------------------------------------------------ motor HAT

describe('Pi 4 with the motor driver HAT (9.14)', () => {
  function motorProject(python: string): SimSessionConfig {
    const parts = [
      piPart(),
      mountedHat('motorhat', 'hat_motor_pca9685'),
      part('psu', 'bench_psu', { properties: { v_set: 9 } }),
      part('m1', 'motor_130'),
    ]
    const wires = [
      wire('psu', 'positive', 'motorhat', 'VM'),
      wire('psu', 'negative', 'motorhat', 'VM_GND'),
      wire('m1', 'positive', 'motorhat', 'M1_A'),
      wire('m1', 'negative', 'motorhat', 'M1_B'),
    ]
    return config(parts, wires, python)
  }

  it('MotorKit().motor1.throttle turns a motor, both ways, and 0 stops it', async () => {
    const run = await start(
      motorProject(`
from adafruit_motorkit import MotorKit
import time
kit = MotorKit()
kit.motor1.throttle = 0.5
print("forward")
time.sleep(1.5)
kit.motor1.throttle = -1.0
print("reverse")
time.sleep(1.5)
kit.motor1.throttle = 0
print("stop")
time.sleep(1.5)
`),
    )
    const motor = () => run.visuals().m1 as MotorVisualState | undefined
    run.step(1400)
    expect(run.stdout()).toContain('forward')
    expect(motor()!.speed).toBeGreaterThan(0.2)
    // 9 V supply, 0.5 V bridge drop, half duty: about 4.25 V average
    expect(motor()!.volts).toBeGreaterThan(3.5)
    expect(motor()!.volts).toBeLessThan(5)
    run.step(1500)
    expect(run.stdout()).toContain('reverse')
    expect(motor()!.speed).toBeLessThan(-0.5)
    run.step(1500)
    expect(run.stdout()).toContain('stop')
    expect(Math.abs(motor()!.speed)).toBeLessThan(0.05)
  }, 120_000)

  it('without motor supply on VM the motor stays still; the stepper loop runs', async () => {
    const base = motorProject(`
from adafruit_motorkit import MotorKit
from adafruit_motor import stepper
import time
kit = MotorKit()
kit.motor1.throttle = 1.0
for i in range(8):
    kit.stepper1.onestep(direction=stepper.FORWARD, style=stepper.DOUBLE)
print("stepped")
time.sleep(1)
`)
    const cfg = {
      ...base,
      parts: base.parts.filter((p) => p.id !== 'psu'),
      wires: base.wires.filter((w) => w.from.partInstanceId !== 'psu'),
    }
    const run = await start(cfg)
    run.step(1800)
    expect(run.stdout()).toContain('stepped')
    const motor = run.visuals().m1 as MotorVisualState | undefined
    expect(motor?.speed ?? 0).toBeCloseTo(0, 1)
  }, 120_000)
})
