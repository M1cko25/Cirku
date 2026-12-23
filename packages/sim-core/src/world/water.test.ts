import {
  createWaterItem,
  tankCapacityL,
  type PlantPot,
  type WaterHose,
  type WaterSettings,
  type WaterTank,
  type WaterTap,
} from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import {
  orificeLpm,
  puddleRadiusM,
  pumpFlowLpm,
  WaterSimulation,
  type WaterPartInputs,
  type WaterPartRef,
} from './water'

const tank = (extra: Partial<WaterTank> = {}): WaterTank => ({
  ...(createWaterItem({
    id: 'tank',
    kind: 'tank',
    existing: [],
    position: [0, 0, 0],
  }) as WaterTank),
  ...extra,
})
const pot = (extra: Partial<PlantPot> = {}): PlantPot => ({
  ...(createWaterItem({ id: 'pot', kind: 'pot', existing: [], position: [0.5, 0, 0] }) as PlantPot),
  drying: 'off',
  ...extra,
})
const tap = (extra: Partial<WaterTap> = {}): WaterTap => ({
  ...(createWaterItem({ id: 'tap', kind: 'tap', existing: [], position: [1, 0.3, 0] }) as WaterTap),
  ...extra,
})
const pump: WaterPartRef = { id: 'pump', partId: 'pump_mini', position: [0.05, 0, 0] }
const valve: WaterPartRef = { id: 'valve', partId: 'water_valve_12v', position: [0.3, 0, 0] }
const flow: WaterPartRef = { id: 'flow', partId: 'water_flow_sensor', position: [0.4, 0, 0] }

const part = (id: string) => ({ kind: 'part' as const, id })
const item = (id: string) => ({ kind: 'item' as const, id })
const hose = (id: string, from: WaterHose['from'], to: WaterHose['to']): WaterHose => ({
  id,
  from,
  to,
})

const ON: WaterPartInputs = { pumpSpeed: () => 1, valveOpening: () => 1 }
const OFF: WaterPartInputs = { pumpSpeed: () => 0, valveOpening: () => 0 }

function run(w: WaterSimulation, seconds: number, inputs = ON) {
  for (let i = 0; i < Math.round(seconds * 100); i++) w.step(0.01, inputs)
  return w.state()
}
const sim = (settings: WaterSettings, parts: WaterPartRef[] = []) =>
  new WaterSimulation(settings, parts)

describe('flow formulas', () => {
  it('a pump falls to nothing at its highest lift', () => {
    expect(pumpFlowLpm(100, 0.8, 1, 0)).toBeCloseTo(1.667, 3)
    expect(pumpFlowLpm(100, 0.8, 1, 0.4)).toBeCloseTo(0.833, 3)
    expect(pumpFlowLpm(100, 0.8, 1, 0.8)).toBe(0)
    expect(pumpFlowLpm(100, 0.8, 0, 0)).toBe(0)
  })
  it('a hole lets more water out when it is deeper', () => {
    expect(orificeLpm(0.005, 0)).toBe(0)
    // 5 mm hole, 10 cm deep: 0.6 * 19.6 mm2 * 1.4 m/s = 0.99 L/min.
    expect(orificeLpm(0.005, 0.1)).toBeCloseTo(0.99, 2)
  })
})

describe('pump, hose and pot', () => {
  const settings: WaterSettings = {
    items: [tank(), pot()],
    hoses: [hose('h', part('pump'), item('pot'))],
  }

  it('moves water from the tank into the soil, and none is lost', () => {
    const w = sim(settings, [pump])
    const before = w.state().items
    const after = run(w, 5)
    const moved = before.tank!.litres - after.items.tank!.litres
    expect(moved).toBeGreaterThan(0.1)
    expect(after.items.pot!.soilMoisturePct).toBeGreaterThan(before.pot!.soilMoisturePct)
    expect(after.hoses.h).toBeGreaterThan(1)
    const long = run(w, 60)
    // The soil is soaked and the rest is on the floor.
    expect(long.items.pot!.soilMoisturePct).toBe(100)
    const { litres } = long.puddles.find((p) => p.id === 'pot')!
    const soil = 0.7 * Math.PI * 0.07 ** 2 * 0.12 * 0.9 * 0.4 * 1000
    expect(litres + soil + long.items.tank!.litres).toBeCloseTo(2.5, 2)
  })

  it('does nothing while the pump is off, beside the tank or dry', () => {
    expect(run(sim(settings, [pump]), 2, OFF).items.tank!.litres).toBe(2.5)
    const beside = { ...pump, position: [0.3, 0, 0] as const }
    expect(run(sim(settings, [beside]), 2).items.tank!.litres).toBe(2.5)
    const long = run(sim({ ...settings, items: [tank({ litres: 0.2 }), pot()] }, [pump]), 60)
    // The last 5 mm stays under the pump's inlet.
    expect(long.items.tank!.litres).toBeCloseTo(0.12, 2)
    expect(long.hoses.h).toBe(0)
  })

  it('cannot lift the water higher than 0.8 m', () => {
    const high = { ...settings, items: [tank(), pot({ position: [0.5, 1, 0] })] }
    expect(run(sim(high, [pump]), 2).items.tank!.litres).toBe(2.5)
  })

  it('tells which pumps have a hose', () => {
    expect(sim(settings, [pump]).hasHose('pump')).toBe(true)
    expect(sim({ items: [tank()] }, [pump]).hasHose('pump')).toBe(false)
  })
})

describe('tap, valve and flow sensor', () => {
  const settings: WaterSettings = {
    items: [tap(), tank({ ntu: 1000, saltPpt: 30, litres: 1 })],
    hoses: [
      hose('a', item('tap'), part('valve')),
      hose('b', part('valve'), part('flow')),
      hose('c', part('flow'), item('tank')),
    ],
  }

  it('fills the tank only while the valve is open, and clean water thins the dirt', () => {
    const w = sim(settings, [valve, flow])
    expect(run(w, 5, OFF).items.tank!.litres).toBe(1)
    const s = run(w, 10)
    expect(s.items.tank!.litres).toBeCloseTo(2, 2)
    expect(s.items.tank!.ntu).toBeCloseTo(500, 0)
    expect(s.items.tank!.saltPpt).toBeCloseTo(15, 1)
    expect(w.sample('flow', flow.position).flowLpm).toBeCloseTo(6, 6)
    expect(s.hoses).toEqual({ a: 6, b: 6, c: 6 })
  })

  it('a full tank runs over', () => {
    const s = run(sim(settings, [valve, flow]), 60)
    expect(s.items.tank!.litres).toBeCloseTo(3.6, 3)
    expect(s.puddles[0]!.litres).toBeCloseTo(3.4, 1)
    expect(s.puddles[0]!.radiusM).toBeCloseTo(puddleRadiusM(3.4), 1)
  })

  it('an open end pours on the floor, and a puddle wets what lies in it', () => {
    const w = sim({ ...settings, hoses: settings.hoses!.slice(0, 2) }, [valve, flow])
    const s = run(w, 10)
    expect(s.puddles).toHaveLength(1)
    expect(w.sample('x', [0.42, 0, 0]).depthM).toBeGreaterThan(0)
    expect(w.sample('x', [3, 0, 0]).depthM).toBe(0)
  })

  it('the tap button closes it', () => {
    const w = sim(settings, [valve, flow])
    expect(w.act('tap', { kind: 'tap', open: false })).toBe(true)
    expect(run(w, 5).items.tank!.litres).toBe(1)
  })
})

describe('gravity', () => {
  const low = tank({ id: 'low', name: 'Low', litres: 0, position: [0.6, 0, 0] })
  it('drains a tank on a stand into a lower one, but never uphill', () => {
    const down: WaterSettings = {
      items: [tank({ position: [0, 0.5, 0] }), low],
      hoses: [hose('h', item('tank'), item('low'))],
    }
    const s = run(sim(down), 5)
    expect(s.items.low!.litres).toBeGreaterThan(0.1)
    expect(s.items.low!.litres + s.items.tank!.litres).toBeCloseTo(2.5, 3)
    const up: WaterSettings = {
      items: [tank(), { ...low, position: [0.6, 0.5, 0] }],
      hoses: [hose('h', item('tank'), item('low'))],
    }
    expect(run(sim(up), 5).items.low!.litres).toBe(0)
  })
})

describe('rain, leaks and drying soil', () => {
  it('one hour of heavy rain is 50 mm, and a lid keeps it out', () => {
    const items = [tank({ litres: 0 }), tank({ id: 'covered', litres: 0, lid: true })]
    const s = run(sim({ items, rain: 'heavy', rainHourSec: 10 }), 10)
    // 50 mm on 0.024 m2 = 1.2 litres.
    expect(s.items.tank!.litres).toBeCloseTo(1.2, 3)
    expect(s.items.covered!.litres).toBe(0)
  })

  it('a hole empties the tank down to its height; a drip is slow', () => {
    const w = sim({ items: [tank({ leak: 'hole', leakHeightM: 0.05 })] })
    const s = run(w, 300)
    expect(s.items.tank!.litres).toBeCloseTo(1.2, 1)
    expect(s.puddles[0]!.litres).toBeGreaterThan(1.2)
    expect(run(sim({ items: [tank({ leak: 'drip' })] }), 60).items.tank!.litres).toBeCloseTo(2.4, 2)
  })

  it('soil dries out when asked to', () => {
    const s = run(sim({ items: [pot({ soilMoisturePct: 50, drying: 'fast' })] }), 60)
    expect(s.items.pot!.soilMoisturePct).toBeCloseTo(45, 1)
  })
})

describe('buttons, live edits and stop', () => {
  it('dirt, salt, add and empty', () => {
    const w = sim({ items: [tank({ litres: 1 }), pot()] })
    expect(w.act('tank', { kind: 'dirt', ntu: 500 })).toBe(true)
    expect(w.act('tank', { kind: 'salt', ppt: 10 })).toBe(true)
    expect(w.act('tank', { kind: 'add', litres: 1 })).toBe(true)
    expect(w.state().items.tank).toMatchObject({ litres: 2, ntu: 250, saltPpt: 5 })
    expect(w.act('tank', { kind: 'empty' })).toBe(true)
    expect(w.state().items.tank).toMatchObject({ litres: 0, ntu: 0, saltPpt: 0 })
    expect(w.act('tank', { kind: 'dirt', ntu: 5 })).toBe(false)
    expect(w.act('pot', { kind: 'empty' })).toBe(false)
    expect(w.act('nope', { kind: 'empty' })).toBe(false)
    w.reset()
    expect(w.state().items.tank!.litres).toBe(1)
  })

  it('keeps the level and the leak button when another setting changes', () => {
    const w = sim({ items: [tank({ litres: 1 })] })
    w.act('tank', { kind: 'add', litres: 1 })
    w.act('tank', { kind: 'leak', leak: 'drip' })
    w.update({ items: [tank({ litres: 1, name: 'Big' })], rain: 'light' })
    expect(w.state().items.tank).toMatchObject({ litres: 2, leak: 'drip' })
    w.update({ items: [tank({ heightM: 0.05 })] })
    expect(w.state().items.tank!.litres).toBeCloseTo(tankCapacityL(tank({ heightM: 0.05 })), 4)
    w.update({ items: [] })
    expect(w.isEmpty).toBe(true)
  })

  it('a display copy follows the state', () => {
    const settings: WaterSettings = {
      items: [tank(), pot()],
      hoses: [hose('h', part('pump'), item('pot'))],
    }
    const w = sim(settings, [pump])
    const copy = sim(settings, [pump])
    const s = run(w, 3)
    copy.applyState(s)
    expect(copy.state()).toEqual(s)
    expect(copy.soilMoistureAt([0.5, 0.1, 0])).toBeCloseTo(s.items.pot!.soilMoisturePct / 100, 6)
    expect(copy.soilMoistureAt([2, 0, 0])).toBeNull()
  })

  it('is the same every time', () => {
    const settings: WaterSettings = {
      items: [tank({ leak: 'hole' }), pot(), tap()],
      rain: 'heavy',
      hoses: [hose('h', part('pump'), item('pot')), hose('t', item('tap'), item('tank'))],
    }
    expect(run(sim(settings, [pump]), 20)).toEqual(run(sim(settings, [pump]), 20))
  })
})

describe('what sensors see', () => {
  it('depth, dirt and salt at a position', () => {
    const w = sim({ items: [tank({ litres: 2.4, ntu: 40, saltPpt: 3 })], rain: 'medium' })
    const s = w.sample('p', [0, 0.02, 0])
    expect(s.depthM).toBeCloseTo(0.08, 6)
    expect(s).toMatchObject({ ntu: 40, saltPpt: 3, rain: 0.7, flowLpm: 0 })
    expect(w.sample('p', [1, 0, 0])).toMatchObject({ depthM: 0, ntu: 0, rain: 0.7 })
  })

  it('an ultrasonic beam from the rim finds the water, from the side the wall', () => {
    const w = sim({ items: [tank({ litres: 2.4 })] })
    expect(w.raycast([0, 0.18, 0], [0, -1, 0], 4)).toMatchObject({
      targetId: 'tank',
      targetKind: 'water',
    })
    expect(w.raycast([0, 0.18, 0], [0, -1, 0], 4)!.distanceM).toBeCloseTo(0.08, 6)
    expect(w.raycast([-1, 0.05, 0], [1, 0, 0], 4)!.distanceM).toBeCloseTo(0.9, 6)
    expect(w.raycast([-1, 0.5, 0], [1, 0, 0], 4)).toBeNull()
    const round = sim({ items: [tank({ shape: 'round', litres: 0 })] })
    expect(round.raycast([0, 0.18, 0], [0, -1, 0], 4)!.distanceM).toBeCloseTo(0.18, 6)
    expect(round.raycast([0, 0.05, 1], [0, 0, -1], 4)!.distanceM).toBeCloseTo(0.9, 6)
  })
})
