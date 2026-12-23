import { describe, expect, it } from 'vitest'
import { waterSettingsSchema, type WaterHose, type WaterItem } from './schema'
import {
  createWaterItem,
  hoseProblem,
  potCapacityL,
  pruneHoses,
  tankCapacityL,
  tankDepthM,
  waterContainerAt,
  waterDropPose,
} from './water'

const tank = createWaterItem({ id: 'tank-1', kind: 'tank', existing: [], position: [0, 0, 0] })
const pot = createWaterItem({ id: 'pot-1', kind: 'pot', existing: [tank], position: [0.5, 0, 0] })
const tap = createWaterItem({ id: 'tap-1', kind: 'tap', existing: [tank], position: [1, 0.3, 0] })
const items: WaterItem[] = [tank, pot, tap]

describe('water items', () => {
  it('new ones are valid, numbered and hold what their size says', () => {
    expect(waterSettingsSchema.parse({ items })).toEqual({ items })
    expect(createWaterItem({ id: 'x', kind: 'tank', existing: items }).name).toBe('Tank 2')
    if (tank.kind !== 'tank' || pot.kind !== 'pot') throw new Error('kinds')
    // 20 x 12 x 15 cm = 3.6 litres.
    expect(tankCapacityL(tank)).toBeCloseTo(3.6, 6)
    expect(tankDepthM(tank, 2.4)).toBeCloseTo(0.1, 6)
    expect(tankDepthM(tank, 99)).toBe(0.15)
    expect(tankCapacityL({ ...tank, shape: 'round' })).toBeCloseTo(Math.PI * 0.01 * 150, 3)
    expect(potCapacityL(pot)).toBeGreaterThan(0.3)
  })

  it('finds the tank a part stands in, and nothing beside or far above it', () => {
    expect(waterContainerAt(items, [0.05, 0, 0.02])?.id).toBe('tank-1')
    expect(waterContainerAt(items, [0.05, 0.18, 0.02])?.id).toBe('tank-1')
    expect(waterContainerAt(items, [0.05, 0.9, 0.02])).toBeNull()
    expect(waterContainerAt(items, [0.3, 0, 0])).toBeNull()
    expect(waterContainerAt(items, [0.5, 0.05, 0])?.id).toBe('pot-1')
  })
})

describe('waterDropPose', () => {
  it('puts parts where they belong', () => {
    expect(waterDropPose('pump_mini', [0.05, 0.3, 0], items)).toEqual({
      itemId: 'tank-1',
      position: [0.05, 0, 0],
    })
    expect(waterDropPose('float_switch', [0.05, 0, 0], items)!.position[1]).toBeCloseTo(0.12, 6)
    const sonar = waterDropPose('ultrasonic_hcsr04', [0.05, 0, 0.03], items)!
    expect(sonar.position).toEqual([0, 0.18, 0])
    expect(sonar.rotation).toBeDefined()
    expect(waterDropPose('soil_module', [0.5, 0, 0], items)!.itemId).toBe('pot-1')
  })

  it('leaves everything else alone', () => {
    expect(waterDropPose('uno', [0, 0, 0], items)).toBeNull()
    expect(waterDropPose('pump_mini', [0.5, 0, 0], items)).toBeNull()
    expect(waterDropPose('pump_mini', [2, 0, 0], items)).toBeNull()
    const bare = [{ ...tank, sensorHolder: false } as WaterItem]
    expect(waterDropPose('ultrasonic_hcsr04', [0, 0, 0], bare)).toBeNull()
  })
})

describe('hoses', () => {
  const parts = [
    { id: 'pump', partId: 'pump_mini' },
    { id: 'valve', partId: 'water_valve_12v' },
    { id: 'flow', partId: 'water_flow_sensor' },
    { id: 'uno', partId: 'uno' },
  ]
  const part = (id: string) => ({ kind: 'part' as const, id })
  const item = (id: string) => ({ kind: 'item' as const, id })
  const floor = { kind: 'floor' as const, position: [0, 0, 1] as [number, number, number] }
  const problem = (from: WaterHose['from'], to: WaterHose['to'], others: WaterHose[] = []) =>
    hoseProblem({ from, to }, items, parts, others)

  it('accepts the lines of the guide', () => {
    expect(problem(part('pump'), item('pot-1'))).toBeNull()
    expect(problem(item('tap-1'), part('valve'))).toBeNull()
    expect(problem(part('valve'), item('tank-1'))).toBeNull()
    expect(problem(item('tank-1'), floor)).toBeNull()
  })

  it('says why others are not possible', () => {
    expect(problem(floor, item('tank-1'))).toMatch(/starts at/)
    expect(problem(item('pot-1'), floor)).toMatch(/plant pot/)
    expect(problem(part('uno'), floor)).toMatch(/no hose connection/)
    expect(problem(item('tank-1'), part('pump'))).toMatch(/Put it in a tank/)
    expect(problem(item('tank-1'), item('tap-1'))).toMatch(/end at a tap/)
    expect(problem(item('tank-1'), item('tank-1'))).toMatch(/where it starts/)
    expect(problem(part('nope'), floor)).toMatch(/no part/)
  })

  it('allows one hose per outlet and inlet, and no loops', () => {
    const others: WaterHose[] = [{ id: 'h1', from: part('valve'), to: part('flow') }]
    expect(problem(part('valve'), floor, others)).toMatch(/already a hose on this outlet/)
    expect(problem(item('tap-1'), part('flow'), others)).toMatch(/already a hose on this inlet/)
    expect(problem(part('flow'), part('valve'), others)).toMatch(/loop/)
  })

  it('go away with their tank or part', () => {
    const water = {
      items,
      hoses: [
        { id: 'a', from: part('pump'), to: item('pot-1') },
        { id: 'b', from: part('gone'), to: item('pot-1') },
        { id: 'c', from: item('tank-9'), to: floor },
      ],
    }
    expect(pruneHoses(water, new Set(['pump']))!.hoses!.map((h) => h.id)).toEqual(['a'])
    const clean = { items, hoses: [water.hoses[0]!] }
    expect(pruneHoses(clean, new Set(['pump']))).toBe(clean)
  })
})
