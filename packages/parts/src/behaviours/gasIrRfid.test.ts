import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  computeForwardVector,
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  type PartBehaviourInputs,
  type PartBehaviourModule,
  type SimQuat,
  type SimVec3,
  type WorldContext,
} from '../sdk'
import {
  formatRfidUid,
  irObstacleBeam,
  irObstacleBehaviour,
  MifareClassicCard,
  mq135Behaviour,
  mq135Voltage,
  parseRfidUid,
  rfidCrc16,
  RfidField,
} from './index'

const POWER = {
  VCC: { level: 'high', digital: true, voltage: 5 },
  GND: { level: 'low', digital: false, voltage: 0 },
} as const

function make(
  module: PartBehaviourModule,
  partId: string,
  properties: Record<string, unknown> = {},
  position: SimVec3 = [0, 0, 0],
  rotation: SimQuat = [0, 0, 0, 1],
) {
  const manifest = partCatalog.get(partId)!
  const inst = module.create({
    partInstanceId: 'p',
    partId,
    manifest,
    properties: { ...manifest.properties, ...properties },
    position,
    rotation,
    forward: computeForwardVector(rotation),
    rng: { next: () => 0.5, nextInt: () => 0 },
  })
  return (extra: Partial<PartBehaviourInputs> = {}) =>
    inst.step({
      timeNs: 0n,
      dtNs: 1_000_000n,
      pins: POWER,
      environment: DEFAULT_ENVIRONMENT_SAMPLE,
      world: EMPTY_WORLD_CONTEXT,
      rng: { next: () => 0.5, nextInt: () => 0 },
      ...extra,
    })
}

describe('MQ-135', () => {
  const air = (gasPpm: number) => ({ environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, gasPpm } })

  it('AO rises with the gas level and stays inside the supply', () => {
    const step = make(mq135Behaviour, 'mq135')
    const volts = [400, 800, 2000, 5000].map((ppm) => step(air(ppm)).analogVoltages!.AO!)
    for (let i = 1; i < volts.length; i++) expect(volts[i]).toBeGreaterThan(volts[i - 1]!)
    expect(volts[0]).toBeGreaterThan(0.5)
    expect(volts.at(-1)).toBeLessThan(5)
  })

  it('the formula of the Arduino MQ135 libraries gives the ppm back', () => {
    const v = mq135Voltage(1000, 5)
    const rs = (5 / v - 1) * 10_000
    expect(116.6 * Math.pow(rs / 76_000, -2.77)).toBeCloseTo(1000, 0)
  })

  it('DO goes LOW at the threshold', () => {
    const step = make(mq135Behaviour, 'mq135', { threshold_ppm: 900 })
    expect(step(air(899)).pinDrives!.DO!.mode).toBe('output_high')
    expect(step(air(900)).pinDrives!.DO!.mode).toBe('output_low')
  })

  it('without power AO is 0 V and DO is not driven', () => {
    const out = make(mq135Behaviour, 'mq135')({ pins: {} })
    expect(out.analogVoltages!.AO).toBe(0)
    expect(out.pinDrives?.DO).toBeUndefined()
  })
})

describe('IR obstacle sensor', () => {
  /** A wall across the beam `distanceM` away; records the ray. */
  function wall(distanceM: number) {
    const rays: { origin: SimVec3; direction: SimVec3; maxM: number }[] = []
    const world = {
      ...EMPTY_WORLD_CONTEXT,
      raycast: (origin: SimVec3, direction: SimVec3, maxM: number) => {
        rays.push({ origin, direction, maxM })
        return distanceM <= maxM
          ? { distanceM, point: origin, targetId: 'wall', targetType: 'obstacle' }
          : null
      },
    } as unknown as WorldContext
    return { world, rays }
  }
  const out = (step: ReturnType<typeof make>, extra: Partial<PartBehaviourInputs>) =>
    step(extra).pinDrives!.OUT!.mode

  it('OUT is LOW between 2 and 30 cm', () => {
    const step = make(irObstacleBehaviour, 'ir_obstacle')
    expect(out(step, { world: wall(0.01).world })).toBe('output_high')
    expect(out(step, { world: wall(0.1).world })).toBe('output_low')
    expect(out(step, { world: wall(0.31).world })).toBe('output_high')
    expect(out(step, {})).toBe('output_high')
  })

  it('the range is editable, and "Object in front" triggers it by hand', () => {
    const step = make(irObstacleBehaviour, 'ir_obstacle', { range_m: 0.05 })
    expect(out(step, { world: wall(0.1).world })).toBe('output_high')
    expect(out(step, { touched: true })).toBe('output_low')
  })

  it('looks out of the lens end, turned with the part', () => {
    const half = Math.SQRT1_2
    // 90 degrees about Y: local +X points to world -Z.
    const beam = irObstacleBeam([1, 0, 0], [0, half, 0, half])
    expect(beam.direction[0]).toBeCloseTo(0)
    expect(beam.direction[2]).toBeCloseTo(-1)
    expect(beam.origin[0]).toBeCloseTo(1)
    expect(beam.origin[2]).toBeLessThan(-0.01)
  })
})

describe('RFID cards', () => {
  it('parses and formats UIDs', () => {
    expect(formatRfidUid(parseRfidUid('de:ad:be:ef')!)).toBe('DE AD BE EF')
    expect(parseRfidUid('DEADBEEF')).toEqual([0xde, 0xad, 0xbe, 0xef])
    expect(parseRfidUid('04 12 34 56 78 9A BC')).toHaveLength(7)
    for (const bad of ['', 'DE AD', 'DE AD BE EF 01', 'XY AD BE EF', 5, undefined]) {
      expect(parseRfidUid(bad)).toBeNull()
    }
  })

  it('CRC_A matches the ISO 14443-3 example', () => {
    expect(rfidCrc16([0x00, 0x00])).toBe(0x1ea0)
    expect(rfidCrc16([0x12, 0x34])).toBe(0xcf26)
  })

  const withCrc = (d: number[]) => {
    const c = rfidCrc16(d)
    return [...d, c & 0xff, c >> 8]
  }
  const KEY = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
  function selected() {
    const card = new MifareClassicCard('c', [1, 2, 3, 4])
    card.receive([0x26], 7, false)
    card.receive([0x93, 0x20], 0, false)
    card.receive(withCrc([0x93, 0x70, 1, 2, 3, 4, 4]), 0, false)
    return card
  }

  it('needs the right key, and only opens that sector', () => {
    expect(selected().authenticate(false, 4, [1, 1, 1, 1, 1, 1])).toBe(false)
    const card = selected()
    expect(card.receive(withCrc([0x30, 4]), 0, true)!.lastBits).toBe(4) // NAK: no login yet
    const open = selected()
    expect(open.authenticate(false, 4, KEY)).toBe(true)
    expect(open.receive(withCrc([0x30, 5]), 0, true)!.bytes).toHaveLength(18)
    expect(open.receive(withCrc([0x30, 8]), 0, true)!.lastBits).toBe(4)
  })

  it('a halted card ignores REQA but answers WUPA', () => {
    const card = selected()
    card.receive(withCrc([0x50, 0]), 0, false)
    expect(card.receive([0x26], 7, false)).toBeNull()
    expect(card.receive([0x26], 7, false)).toBeNull()
    expect(card.receive([0x52], 7, false)).not.toBeNull()
  })

  it('value blocks count up and down', () => {
    const card = selected()
    card.authenticate(false, 4, KEY)
    const value = [10, 0, 0, 0, 0xf5, 0xff, 0xff, 0xff, 10, 0, 0, 0, 4, 0xfb, 4, 0xfb]
    card.receive(withCrc([0xa0, 4]), 0, true)
    card.receive(withCrc(value), 0, true)
    card.receive(withCrc([0xc0, 4]), 0, true)
    card.receive(withCrc([3, 0, 0, 0]), 0, true)
    card.receive(withCrc([0xb0, 4]), 0, true)
    expect(card.readBlock(4)[0]).toBe(7)
    expect(card.readBlock(4)[4]).toBe(0xf8)
  })

  it('reset puts cards home with factory memory', () => {
    const field = new RfidField([
      {
        id: 'c',
        partId: 'rfid_card',
        properties: { uid: '01 02 03 04' },
        transform: { position: [1, 0, 0] },
      },
    ])
    field.hold('c', 'r', null)
    expect(field.cardsAt('r', [0, 0, 0], 0.05, 0n)).toHaveLength(1)
    expect(field.cardsAt('other', [1, 0, 0], 0.05, 0n)).toHaveLength(0)
    field.hold('c', 'r', 1000n)
    expect(field.cardsAt('r', [0, 0, 0], 0.05, 999n)).toHaveLength(1)
    expect(field.cardsAt('r', [0, 0, 0], 0.05, 1000n)).toHaveLength(0)
    field.move('c', [0.01, 0, 0])
    expect(field.cardsAt('r', [0, 0, 0], 0.05, 2000n)).toHaveLength(1)
    field.reset()
    expect(field.cardsAt('r', [0, 0, 0], 0.05, 0n)).toHaveLength(0)
  })
})
