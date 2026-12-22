// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimBoardConfig, SimSessionConfig } from './simTypes'

/*
 * RC522 reader through the session core on every board family (ADR-098). The firmware is the same
 * sketch on the stock Arduino MFRC522 library, compiled for each board (the .ino sits beside each
 * file in packages/emulators/src/fixtures): it prints the UID, reads block 4 and writes it back + 1.
 */

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/emulators/src/fixtures',
)
const bytes = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)))
const text = (name: string) => readFileSync(join(FIXTURES, name), 'utf8')

type Pins = Record<'SDA' | 'SCK' | 'MOSI' | 'MISO' | 'RST' | 'VCC' | 'GND', string>

const UNO_PINS: Pins = {
  SDA: 'D10',
  SCK: 'D13',
  MOSI: 'D11',
  MISO: 'D12',
  RST: 'D9',
  VCC: '3V3',
  GND: 'GND_1',
}

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position: [0, 0, 0] },
    properties: {},
    pinLabels: {},
    ...extra,
  } as PartInstance
}

/** Board + reader at the origin, a card 1 m away (out of the field), wired by `pins`. */
function config(
  board: Omit<SimBoardConfig, 'id' | 'hex'> & { hex?: string },
  pins: Partial<Pins>,
  cards: PartInstance[] = [card('card', 'DE AD BE EF')],
): SimSessionConfig {
  const parts = [part('mcu', board.partId), part('reader', 'rfid_rc522'), ...cards]
  const wires: Wire[] = Object.entries(pins).map(([pin, boardPin], i) => ({
    id: `w${i}`,
    from: { partInstanceId: 'reader', pinId: pin },
    to: { partInstanceId: 'mcu', pinId: boardPin },
    color: '#22aa55',
    bends: [],
  }))
  return {
    seed: 3,
    parts,
    wires,
    contacts: [],
    manifests: [...new Set(parts.map((p) => p.partId))].map((id) => partCatalog.get(id)!),
    boards: [{ hex: '', ...board, id: 'mcu' }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

function card(id: string, uid: string, partId = 'rfid_card'): PartInstance {
  return part(id, partId, {
    properties: { uid },
    transform: { ...IDENTITY_TRANSFORM, position: [1, 0, 0] },
  })
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

async function start(cfg: SimSessionConfig) {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  await core.bootGuests()
  let serial = ''
  return {
    core,
    /** Runs `ms` of simulated time and returns what the sketch printed in it. */
    run(ms: number): string {
      const from = serial.length
      for (let i = 0; i < ms / 10; i++) {
        core.stepSlices(10)
        for (const chunk of core.takeSnapshot().uart) serial += String.fromCharCode(...chunk.bytes)
      }
      return serial.slice(from)
    },
  }
}

const BOARDS: [string, Omit<SimBoardConfig, 'id' | 'hex'> & { hex?: string }, Pins][] = [
  ['Uno', { partId: 'uno', mcu: 'atmega328p', hex: text('rfid-uno.hex') }, UNO_PINS],
  [
    'Mega 2560',
    { partId: 'mega2560', mcu: 'atmega2560', hex: text('rfid-mega.hex') },
    { ...UNO_PINS, SDA: 'D53', SCK: 'D52', MOSI: 'D51', MISO: 'D50', RST: 'D5' },
  ],
  [
    'Pico',
    { partId: 'pico', mcu: 'rp2040', uf2: bytes('rfid-pico.uf2') },
    { SDA: 'GP17', SCK: 'GP18', MOSI: 'GP19', MISO: 'GP16', RST: 'GP20', VCC: '3V3', GND: 'GND_1' },
  ],
  [
    'ESP32',
    { partId: 'esp32_devkit_v1', mcu: 'esp32-hal', wasm: bytes('rfid-esp32.wasm') },
    { SDA: 'D5', SCK: 'D18', MOSI: 'D23', MISO: 'D19', RST: 'D27', VCC: '3V3', GND: 'GND_1' },
  ],
  [
    'NodeMCU',
    { partId: 'esp8266_nodemcu', mcu: 'esp8266-hal', wasm: bytes('rfid-esp8266.wasm') },
    { SDA: 'D8', SCK: 'D5', MOSI: 'D7', MISO: 'D6', RST: 'D1', VCC: '3V3_1', GND: 'GND_1' },
  ],
]

describe('RC522 with the stock MFRC522 library', () => {
  it.each(BOARDS)(
    '%s: a tapped card is read, written and read back',
    async (_name, board, pins) => {
      const s = await start(config(board, pins))
      expect(s.run(400)).toMatch(/chip 92\r\nready/)
      expect(s.core.setRfidCard('card', { kind: 'tap', readerId: 'reader' })).toBe(true)
      expect(s.run(800)).toBe('uid DE AD BE EF\r\nMIFARE 1KB\r\nvisits 0\r\nstatus Success.\r\n')
      // The tap ends after one second; a second tap sees what the first one wrote.
      expect(s.run(400)).toBe('')
      s.core.setRfidCard('card', { kind: 'tap', readerId: 'reader' })
      expect(s.run(800)).toContain('visits 1')
    },
    120_000,
  )

  it('works on the ICSP header of the Uno', async () => {
    const pins = { ...UNO_PINS, SCK: 'ICSP_SCK', MOSI: 'ICSP_MOSI', MISO: 'ICSP_MISO' }
    const s = await start(config(BOARDS[0]![1], pins))
    s.run(300)
    s.core.setRfidCard('card', { kind: 'tap', readerId: 'reader' })
    expect(s.run(500)).toContain('uid DE AD BE EF')
  }, 60_000)

  it('Raspberry Pi: SimpleMFRC522 writes a text on a card and reads it back', async () => {
    const python = `
from mfrc522 import MFRC522, SimpleMFRC522
import RPi.GPIO as GPIO
reader = SimpleMFRC522()
print("version", hex(reader.READER.Read_MFRC522(MFRC522.VersionReg)))
print("none", reader.read_no_block())
print("wrote", reader.write("Hello Cirku"))
id, text = reader.read()
print("read", id, repr(text.strip()))
GPIO.cleanup()
`
    const pins: Pins = {
      SDA: 'GPIO8',
      SCK: 'GPIO11',
      MOSI: 'GPIO10',
      MISO: 'GPIO9',
      RST: 'GPIO25',
      VCC: '3V3_1',
      GND: 'GND_1',
    }
    const s = await start(config({ partId: 'pi4b', mcu: 'pi', python }, pins))
    expect(s.run(300)).toMatch(/version 0x92\r?\nnone \(None, None\)/)
    s.core.setRfidCard('card', { kind: 'hold', readerId: 'reader' })
    const out = s.run(1000)
    // The pip package's id is the UID and its check byte as one number.
    expect(out).toContain(`read ${0xdeadbeef * 256 + (0xde ^ 0xad ^ 0xbe ^ 0xef)} 'Hello Cirku'`)
  }, 120_000)

  it('sees a card dragged within 5 cm, and only then', async () => {
    const s = await start(config(BOARDS[0]![1], UNO_PINS))
    s.run(300)
    s.core.setRfidCard('card', { kind: 'move', position: [0.06, 0, 0] })
    expect(s.run(300)).toBe('')
    s.core.setRfidCard('card', { kind: 'move', position: [0.03, 0.01, 0] })
    expect(s.run(300)).toContain('uid DE AD BE EF')
    s.core.setRfidCard('card', { kind: 'move', position: null })
    s.run(100)
    const visual = s.core.takeSnapshot().visuals?.reader
    if (visual) expect(visual).toMatchObject({ readings: { cards: 0 } })
    expect(s.run(300)).toBe('')
  }, 60_000)

  it('holds a card until it is released, and reads a 7-byte UID', async () => {
    const s = await start(
      config(BOARDS[0]![1], UNO_PINS, [card('tag', '04 12 34 56 78 9A BC', 'rfid_tag')]),
    )
    s.run(300)
    s.core.setRfidCard('tag', { kind: 'hold', readerId: 'reader' })
    expect(s.run(2500)).toContain('uid 04 12 34 56 78 9A BC')
    // Still there, but the sketch halted it: a held card is reported once.
    expect(s.run(500)).toBe('')
    s.core.setRfidCard('tag', { kind: 'release' })
    s.run(200)
    s.core.setRfidCard('tag', { kind: 'hold', readerId: 'reader' })
    expect(s.run(500)).toContain('visits 1')
  }, 60_000)

  it('reads two cards on the reader one after the other', async () => {
    const s = await start(
      config(BOARDS[0]![1], UNO_PINS, [card('a', '11 11 11 11'), card('b', '22 22 22 22')]),
    )
    s.run(300)
    s.core.setRfidCard('a', { kind: 'hold', readerId: 'reader' })
    s.core.setRfidCard('b', { kind: 'hold', readerId: 'reader' })
    const out = s.run(1000)
    expect(out.match(/uid .*/g)?.map((l) => l.trim())).toEqual([
      'uid 11 11 11 11',
      'uid 22 22 22 22',
    ])
  }, 60_000)

  it.each(['VCC', 'GND', 'SDA', 'SCK', 'MOSI', 'MISO'] as const)(
    'without the %s wire the sketch finds no chip',
    async (missing) => {
      const pins: Partial<Pins> = { ...UNO_PINS }
      delete pins[missing]
      const s = await start(config(BOARDS[0]![1], pins))
      const boot = s.run(1500)
      expect(boot).toMatch(/chip (0|FF)\r\n/)
      s.core.setRfidCard('card', { kind: 'hold', readerId: 'reader' })
      expect(s.run(1000)).not.toContain('uid')
    },
    60_000,
  )

  it('refuses an unknown card', async () => {
    const s = await start(config(BOARDS[0]![1], UNO_PINS))
    expect(s.core.setRfidCard('nope', { kind: 'release' })).toBe(false)
  })
})
