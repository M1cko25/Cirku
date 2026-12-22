// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { afterEach, describe, expect, it } from 'vitest'
import { AuditCircuit } from './fixtures/outputAudit'
import { SimSessionCore } from './simSessionCore'
import type { SimBoardConfig, SimSnapshot } from './simTypes'

/*
 * Buzzers in whole circuits, on the session core the app runs: a sketch's tone has to reach the
 * buzzer from the pin itself, through a series resistor, and through a transistor (the usual way).
 */

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/emulators/src/fixtures',
)
const ESP32: SimBoardConfig = {
  id: 'board',
  partId: 'esp32_devkit_v1',
  mcu: 'esp32-hal',
  hex: '',
  wasm: new Uint8Array(readFileSync(join(FIXTURES, 'buzzer-esp32.wasm'))),
}
const UNO: SimBoardConfig = {
  id: 'board',
  partId: 'uno',
  mcu: 'atmega328p',
  hex: readFileSync(join(FIXTURES, 'buzzer-uno.hex'), 'utf8'),
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

async function start(circuit: AuditCircuit, boards: readonly SimBoardConfig[]) {
  const core = new SimSessionCore(circuit.config(boards), {
    guestLauncher: createNodeGuestLauncher(),
  })
  cores.push(core)
  await core.bootGuests()
  let visuals: NonNullable<SimSnapshot['visuals']> = {}
  /** Runs `ms` and returns the frequency each buzzer sounds at (0 = silent). */
  return (ms: number): Record<string, number> => {
    core.stepSlices(ms)
    visuals = core.takeSnapshot().visuals ?? visuals
    const hz: Record<string, number> = {}
    for (const [id, v] of Object.entries(visuals)) if (v.kind === 'buzzer') hz[id] = v.frequencyHz
    return hz
  }
}

/** A buzzer between `supply` and the collector of an NPN whose base hangs on `pin` through 1 kΩ. */
function behindNpn(c: AuditCircuit, id: string, partId: string, pin: string, supply: string) {
  c.add(id, partId).add(`q-${id}`, 'npn_2n2222').add(`r-${id}`, 'resistor', { resistance: 1000 })
  c.wire(`board.${supply}`, `${id}.positive`).wire(`${id}.negative`, `q-${id}.C`)
  c.wire(`q-${id}.E`, 'board.GND_1').wire(`board.${pin}`, `r-${id}.1`)
  c.wire(`r-${id}.2`, `q-${id}.B`)
}

describe('buzzers on an ESP32', () => {
  it('plays tone() and LEDC notes on passive buzzers wired to the pins', async () => {
    const c = new AuditCircuit().add('board', 'esp32_devkit_v1')
    for (const pin of ['D25', 'D26', 'D27', 'D14']) {
      c.add(pin, 'buzzer_passive').wire(`board.${pin}`, `${pin}.positive`)
      c.wire(`${pin}.negative`, 'board.GND_1')
    }
    const run = await start(c, [ESP32])
    expect(run(100)).toEqual({ D25: 262, D26: 330, D27: 880, D14: 1500 })
    // tone(26, 330, 150) is over; the others go on.
    expect(run(100)).toEqual({ D25: 262, D26: 0, D27: 880, D14: 1500 })
    expect(run(200)).toMatchObject({ D25: 392 })
    expect(run(300)).toEqual({ D25: 0, D26: 0, D27: 0, D14: 0 })
  })

  it('plays two voices through transistors with the buzzers on VIN, and an active one too', async () => {
    const c = new AuditCircuit().add('board', 'esp32_devkit_v1')
    behindNpn(c, 'melody', 'buzzer_passive', 'D25', 'VIN')
    behindNpn(c, 'harmony', 'buzzer_passive', 'D26', 'VIN')
    behindNpn(c, 'beeper', 'buzzer_active', 'D13', 'VIN')
    const run = await start(c, [ESP32])
    expect(run(100)).toEqual({ melody: 262, harmony: 330, beeper: 2300 })
    expect(run(300)).toEqual({ melody: 392, harmony: 0, beeper: 2300 })
    expect(run(300)).toEqual({ melody: 0, harmony: 0, beeper: 0 })
  })

  it('stays silent when the buzzer has no supply', async () => {
    const c = new AuditCircuit().add('board', 'esp32_devkit_v1')
    behindNpn(c, 'bz', 'buzzer_passive', 'D25', 'VIN')
    c.wires.splice(
      c.wires.findIndex((w) => w.from.pinId === 'VIN'),
      1,
    )
    const run = await start(c, [ESP32])
    expect(run(100)).toEqual({ bz: 0 })
  })

  it('is heard in a project where another board comes later', async () => {
    const c = new AuditCircuit().add('board', 'esp32_devkit_v1').add('uno', 'uno')
    c.add('bz', 'buzzer_passive')
      .wire('board.D25', 'bz.positive')
      .wire('bz.negative', 'board.GND_1')
    const run = await start(c, [ESP32, { ...UNO, id: 'uno' }])
    expect(run(100)).toEqual({ bz: 262 })
  })
})

describe('buzzers on an Uno (a toggled pin)', () => {
  const near1k = (hz: number | undefined) => {
    expect(hz).toBeGreaterThan(980)
    expect(hz).toBeLessThan(1010)
  }

  it('sounds from the pin, through a series resistor and through an NPN', async () => {
    const c = new AuditCircuit().add('board', 'uno')
    c.add('direct', 'buzzer_passive').wire('board.D8', 'direct.positive')
    c.wire('direct.negative', 'board.GND_1')
    c.add('r', 'resistor', { resistance: 100 }).add('series', 'buzzer_passive')
    c.wire('board.D8', 'r.1').wire('r.2', 'series.positive').wire('series.negative', 'board.GND_1')
    behindNpn(c, 'npn', 'buzzer_passive', 'D8', '5V')
    const run = await start(c, [UNO])
    run(50)
    // Any slice boundary: the pin may be high or low when the circuit is solved.
    for (let i = 0; i < 10; i++) {
      const hz = run(3)
      near1k(hz.direct)
      near1k(hz.series)
      near1k(hz.npn)
    }
  })

  it('sounds with a PNP on the supply side, and with a MOSFET on the ground side', async () => {
    const c = new AuditCircuit().add('board', 'uno')
    c.add('q', 'pnp_2n2907').add('r', 'resistor', { resistance: 1000 }).add('pnp', 'buzzer_passive')
    c.wire('board.D8', 'r.1').wire('r.2', 'q.B').wire('board.5V', 'q.E').wire('q.C', 'pnp.positive')
    c.wire('pnp.negative', 'board.GND_1')
    c.add('m', 'mosfet_irlz44n').add('fet', 'buzzer_passive').wire('board.D8', 'm.G')
    c.wire('m.S', 'board.GND_1').wire('m.D', 'fet.negative').wire('board.5V', 'fet.positive')
    const run = await start(c, [UNO])
    run(50)
    for (let i = 0; i < 10; i++) {
      const hz = run(3)
      near1k(hz.pnp)
      near1k(hz.fet)
    }
  })
})

describe('buzzers on a Raspberry Pi', () => {
  const pi = (python: string): SimBoardConfig => ({
    id: 'board',
    partId: 'pi4b',
    mcu: 'pi',
    hex: '',
    python,
  })
  /** A passive buzzer straight on GPIO17 and one behind an NPN on GPIO18, both boards' usual ways. */
  function circuit(): AuditCircuit {
    const c = new AuditCircuit().add('board', 'pi4b').add('pin', 'buzzer_passive')
    c.wire('board.GPIO17', 'pin.positive').wire('pin.negative', 'board.GND_1')
    behindNpn(c, 'npn', 'buzzer_passive', 'GPIO18', '5V_1')
    return c
  }

  it('plays an RPi.GPIO PWM melody and goes quiet when the script ends', async () => {
    const run = await start(circuit(), [
      pi(`
import RPi.GPIO as GPIO
import time
GPIO.setmode(GPIO.BCM)
GPIO.setup([17, 18], GPIO.OUT)
a = GPIO.PWM(17, 262)
b = GPIO.PWM(18, 330)
a.start(50)
b.start(50)
time.sleep(0.2)
a.ChangeFrequency(392)
b.stop()
time.sleep(0.2)
`),
    ])
    expect(run(100)).toEqual({ pin: 262, npn: 330 })
    expect(run(200)).toEqual({ pin: 392, npn: 0 })
    expect(run(200)).toEqual({ pin: 0, npn: 0 })
  }, 120_000)

  it('plays notes with gpiozero TonalBuzzer', async () => {
    const run = await start(circuit(), [
      pi(`
from gpiozero import TonalBuzzer
from gpiozero.tones import Tone
from time import sleep
a = TonalBuzzer(17)
b = TonalBuzzer(18, octaves=2)
a.play(Tone("A4"))
b.play("C6")
sleep(0.2)
a.play(Tone(midi=60))
b.stop()
sleep(0.2)
a.value = 1
sleep(0.2)
try:
    a.play("C7")
except ValueError as e:
    a.stop()
sleep(1)
`),
    ])
    expect(run(100)).toEqual({ pin: 440, npn: 1046.5 })
    expect(run(200)).toEqual({ pin: 261.6, npn: 0 })
    expect(run(200)).toEqual({ pin: 880, npn: 0 })
    expect(run(200)).toEqual({ pin: 0, npn: 0 })
  }, 120_000)
})

it('dims a PWMLED on a Raspberry Pi', async () => {
  const c = new AuditCircuit().add('board', 'pi4b').add('r', 'resistor', { resistance: 330 })
  c.add('led', 'led_5mm').wire('board.GPIO17', 'r.1').wire('r.2', 'led.anode')
  c.wire('led.cathode', 'board.GND_1')
  const python = `
from gpiozero import PWMLED
from time import sleep
led = PWMLED(17)
led.value = 0.25
sleep(0.2)
led.on()
sleep(5)
`
  const core = new SimSessionCore(
    c.config([{ id: 'board', partId: 'pi4b', mcu: 'pi', hex: '', python }]),
    { guestLauncher: createNodeGuestLauncher() },
  )
  cores.push(core)
  await core.bootGuests()
  core.stepSlices(100)
  const dim = core.takeSnapshot().leds?.led ?? 0
  core.stepSlices(200)
  const full = core.takeSnapshot().leds?.led ?? 0
  expect(full).toBeGreaterThan(0)
  expect(dim / full).toBeCloseTo(0.25, 2)
}, 120_000)
