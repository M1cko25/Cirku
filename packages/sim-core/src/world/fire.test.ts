import { describe, expect, it } from 'vitest'
import {
  createFireItem,
  fireBoxes,
  type FireItem,
  type FireSettings,
  type WaterSettings,
} from '@cirku/project-format'
import { FireSimulation } from './fire'
import { WaterSimulation } from './water'
import { WorldSimulation } from './worldSimulation'

const item = (kind: FireItem['kind'], patch: Partial<FireItem> = {}): FireItem => ({
  ...createFireItem({ id: patch.id ?? kind, kind, existing: [] }),
  ...patch,
})
const sim = (settings: FireSettings) =>
  new FireSimulation(
    settings,
    fireBoxes({ environment: { fire: settings } as never, scene: { models: [] } }),
  )
const run = (s: { step(dt: number): void }, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / 0.05); i++) s.step(0.05)
}

describe('heat, light and smoke', () => {
  it('a candle gives 1 lux at 1 m and is hot right above it', () => {
    const s = sim({ items: [item('candle')] })
    expect(s.effectAt([1, 0.1, 0]).lightLux).toBeCloseTo(1, 1)
    expect(s.effectAt([0, 0.3, 0]).temperatureC).toBeGreaterThan(20)
    expect(s.effectAt([0.5, 0.1, 0]).temperatureC).toBeLessThan(1)
  })

  it('heat falls with distance and grows with the fire', () => {
    const small = sim({ items: [item('fire', { sizeM: 0.1 })] })
    const big = sim({ items: [item('fire', { sizeM: 0.4 })] })
    const at = (s: FireSimulation, x: number) => s.effectAt([x, 0.1, 0]).temperatureC
    expect(at(small, 0.3)).toBeGreaterThan(at(small, 0.6))
    expect(at(big, 0.6)).toBeGreaterThan(at(small, 0.6))
  })

  it('smoke fills the ceiling first, then comes down, then clears', () => {
    const s = sim({ items: [item('fire')], clearing: 'fast' })
    run(s, 30)
    const early = s.state()
    expect(early.ceilingPpm).toBeGreaterThan(300)
    expect(early.tablePpm).toBeGreaterThan(0)
    expect(early.tablePpm).toBeLessThan(early.ceilingPpm / 2)
    s.act('fire', { kind: 'put_out' })
    run(s, 300)
    expect(s.state().ceilingPpm).toBeLessThan(20)
  })

  it('outside the room there is no smoke layer', () => {
    const s = sim({ items: [item('smoke', { smoke: 1 })], roomM: [2, 2, 2] })
    run(s, 60)
    s.act('smoke', { kind: 'put_out' })
    expect(s.effectAt([0.9, 1.9, 0.9]).gasPpm).toBeGreaterThan(1000)
    expect(s.effectAt([1.5, 1.9, 0]).gasPpm).toBe(0)
  })

  it('starts at once, after a delay, or by hand, and can grow', () => {
    const s = sim({
      items: [
        item('fire', { id: 'a', growSec: 10 }),
        item('fire', { id: 'b', start: 'delay', delaySec: 2 }),
        item('fire', { id: 'c', start: 'hand' }),
      ],
    })
    run(s, 1)
    expect(s.state().items.a!.level).toBeCloseTo(0.19, 1)
    expect(s.state().items.b!.burning).toBe(false)
    run(s, 1.1)
    expect(s.state().items.b!.burning).toBe(true)
    expect(s.state().items.c!.burning).toBe(false)
    expect(s.act('c', { kind: 'light' })).toBe(true)
    expect(s.state().items.c!.level).toBe(1)
  })

  it('gives the same numbers every time, and the display copy follows', () => {
    const settings = { items: [item('fire'), item('box', { position: [0.3, 0, 0] })] }
    const [a, b] = [sim(settings), sim(settings)]
    run(a, 40)
    run(b, 40)
    expect(a.state()).toEqual(b.state())
    const copy = sim(settings)
    copy.applyState(a.state())
    expect(copy.state()).toEqual(a.state())
    expect(copy.effectAt([0.3, 0.2, 0.3]).lightLux).toBeCloseTo(
      a.effectAt([0.3, 0.2, 0.3]).lightLux,
      0,
    )
  })
})

describe('spreading', () => {
  const box = (id: string, x: number, material: 'paper' | 'wood' | 'fabric', burnSec = 60) =>
    item('box', { id, position: [x, 0, 0], boxM: [0.2, 0.2, 0.2], burn: { material, burnSec } })

  /** Seconds until `id` burns, or null within two minutes. */
  const secondsToBurn = (s: FireSimulation, id: string): number | null => {
    for (let t = 0; t < 120; t += 0.05) {
      s.step(0.05)
      if (s.state().items[id]!.burning) return t
    }
    return null
  }

  it('paper catches fire before fabric, fabric before wood', () => {
    const time = (m: 'paper' | 'wood' | 'fabric') =>
      secondsToBurn(sim({ items: [item('fire'), box('b', 0.35, m)] }), 'b')!
    expect(time('paper')).toBeLessThan(time('fabric'))
    expect(time('fabric')).toBeLessThan(time('wood'))
  })

  it('closer is faster, and far away never burns', () => {
    const time = (x: number) =>
      secondsToBurn(sim({ items: [item('fire'), box('b', x, 'paper')] }), 'b')
    expect(time(0.3)!).toBeLessThan(time(0.6)!)
    expect(time(2)).toBeNull()
  })

  it('a candle only lights what is almost touching it', () => {
    const time = (x: number) =>
      secondsToBurn(sim({ items: [item('candle'), box('b', x, 'paper')] }), 'b')
    expect(time(0.14)).not.toBeNull()
    expect(time(0.25)).toBeNull()
  })

  it('goes from one box to the next, burns out and stays black', () => {
    const s = sim({
      items: [item('candle'), box('b1', 0.13, 'paper', 40), box('b2', 0.45, 'paper', 40)],
    })
    run(s, 90)
    expect(s.state().items.b2!.heat).toBeGreaterThan(0)
    run(s, 60)
    expect(s.state().items).toMatchObject({
      b1: { burning: false, burnt: true, level: 0 },
      b2: { burning: false, burnt: true },
    })
    expect(s.act('b1', { kind: 'light' })).toBe(false)
  })

  it('at most eight things burn at once', () => {
    const boxes = Array.from({ length: 12 }, (_, i) => box(`b${i}`, 0.25 * i, 'paper', 600))
    const s = sim({ items: [...boxes, item('fire', { position: [0, 0, 0.3] })] })
    let most = 0
    for (let i = 0; i < 4000; i++) {
      s.step(0.05)
      most = Math.max(most, s.flames().length)
    }
    expect(most).toBe(8)
  })
})

describe('water puts fire out', () => {
  const hose = (lpm: number, x = 0) => ({ jets: [{ x, z: 0, lpm }], rainMmPerS: 0 })
  const secondsToPutOut = (s: FireSimulation, water: ReturnType<typeof hose>, id = 'fire') => {
    for (let t = 0; t < 120; t += 0.05) {
      s.step(0.05, water)
      if (!s.state().items[id]!.burning) return t
    }
    return null
  }

  it('a candle at once, a bigger fire later, the mini pump cannot beat a 1 m fire', () => {
    const candle = sim({ items: [item('candle')] })
    expect(secondsToPutOut(candle, hose(1.7), 'candle')!).toBeLessThan(0.5)
    const at = (sizeM: number) =>
      secondsToPutOut(sim({ items: [item('fire', { sizeM })] }), hose(1.7))
    expect(at(0.1)!).toBeLessThan(at(0.3)!)
    expect(at(1)).toBeNull()
  })

  it('a hose beside the fire does nothing', () => {
    expect(secondsToPutOut(sim({ items: [item('fire')] }), hose(1.7, 0.5))).toBeNull()
  })

  it('a wet box takes longer to catch fire', () => {
    const settings = {
      items: [
        item('fire', { position: [0.4, 0, 0] }),
        item('box', { burn: { material: 'paper', burnSec: 60 } }),
      ],
    }
    const [dry, wet] = [sim(settings), sim(settings)]
    for (let i = 0; i < 60; i++) {
      dry.step(0.05)
      wet.step(0.05, hose(6))
    }
    expect(wet.state().items.box!.heat).toBeLessThan(dry.state().items.box!.heat)
  })

  it('works with the hoses and the rain of the water simulation', () => {
    const make = (water: WaterSettings) =>
      new WorldSimulation({
        water: new WaterSimulation(water),
        fire: sim({ items: [item('fire', { sizeM: 0.15 })] }),
      })
    const tap = make({
      items: [{ id: 't', name: 'Tap', kind: 'tap', position: [1, 0, 0], flowLpm: 6 }],
      hoses: [
        { id: 'h', from: { kind: 'item', id: 't' }, to: { kind: 'floor', position: [0, 0, 0] } },
      ],
    })
    const rain = make({ rain: 'heavy' })
    for (const world of [tap, rain]) {
      for (let i = 0; i < 1200; i++) {
        world.water.step(0.05, { pumpSpeed: () => 0, valveOpening: () => 0 })
        world.stepFire(0.05)
      }
      expect(world.fire.state().items.fire!.burning).toBe(false)
    }
  })
})

describe('in the world', () => {
  it('sensors get the heat, light and smoke on top of the room', () => {
    const world = new WorldSimulation({ fire: sim({ items: [item('fire')] }) })
    const near = world.sampleEnvironment([0.3, 0.05, 0])
    expect(near.temperatureC).toBeGreaterThan(30)
    expect(near.lightLux).toBeGreaterThan(800)
    expect(near.lightNormalized).toBeGreaterThan(0.4)
    expect(near.gasPpm).toBeGreaterThan(400)
    expect(new WorldSimulation().sampleEnvironment([0.3, 0.05, 0]).gasPpm).toBe(400)
  })

  it('a flame sensor sees flames in front of it that nothing hides', () => {
    const settings = { items: [item('fire', { position: [0.5, 0, 0] })] }
    const world = new WorldSimulation({ fire: sim(settings) })
    const eye = [0, 0.05, 0] as const
    expect(world.senseFlame(eye, [1, 0, 0], 60)).toBeGreaterThan(1)
    expect(world.senseFlame(eye, [-1, 0, 0], 60)).toBe(0)
    world.addObstacle({ id: 'wall', min: [0.2, 0, -1], max: [0.25, 2, 1] })
    expect(world.senseFlame(eye, [1, 0, 0], 60)).toBe(0)
  })

  it('a smouldering source has no flame, and a box is in the way of a distance sensor', () => {
    const world = new WorldSimulation({
      fire: sim({ items: [item('smoke'), item('box', { position: [1, 0, 0] })] }),
    })
    expect(world.senseFlame([-0.3, 0.05, 0], [1, 0, 0], 60)).toBe(0)
    expect(world.raycast([0, 0.1, 0], [1, 0, 0], 4)!.distanceM).toBeCloseTo(0.85, 3)
  })
})
