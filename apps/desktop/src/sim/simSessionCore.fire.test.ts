// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createFireItem,
  createWaterItem,
  type FireItem,
  type FireSettings,
  type WaterSettings,
} from '@cirku/project-format'
import type { FireState } from '@cirku/sim-core'
import { describe, expect, it, vi } from 'vitest'
import { AuditCircuit } from './fixtures/outputAudit'
import { SimSessionCore } from './simSessionCore'
import type { SimWorldInput } from './simTypes'

/*
 * Fire and Smoke Simulation v1 through the session core: sensors wired to an Uno that prints
 * analogRead(A0), D2 and D3 every 100 ms (gas-ir-uno.ino), fires in the environment.
 */
const HEX = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/emulators/src/fixtures/gas-ir-uno.hex',
  ),
  'utf8',
)

const item = (kind: FireItem['kind'], patch: Partial<FireItem> = {}): FireItem => ({
  ...createFireItem({ id: patch.id ?? kind, kind, existing: [] }),
  ...patch,
})

function start(circuit: AuditCircuit, fire: FireSettings | undefined, water?: WaterSettings) {
  const world = (f: FireSettings | undefined) =>
    ({
      environment: { temperatureC: 25, humidityPct: 50, lightLux: 300, water, fire: f },
      scene: { models: [] },
      parts: circuit.parts,
    }) as unknown as SimWorldInput
  const core = new SimSessionCore({
    ...circuit.config([{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }]),
    world: world(fire),
  })
  let serial = ''
  let state: FireState | null = null
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      core.stepSlices(Math.min(50, ms - t))
      const snap = core.takeSnapshot()
      if (snap.fire) state = snap.fire
      for (const c of snap.uart) serial += String.fromCharCode(...c.bytes)
    }
    const m = [...serial.matchAll(/ao (\d+) do (\d) ir (\d)\r\n/g)].at(-1)
    return { fire: state, a0: Number(m?.[1]), d2: Number(m?.[2]) }
  }
  return { core, run, setFire: (f: FireSettings) => core.syncWorld(world(f)) }
}

const sensor = (partId: string, at: [number, number, number]) =>
  new AuditCircuit()
    .add('uno', 'uno', {}, [2, 0, 0])
    .add('s', partId, {}, at)
    .wire('s.VCC', 'uno.5V')
    .wire('s.GND', 'uno.GND_1')
    .wire('s.AO', 'uno.A0')
    .wire('s.DO', 'uno.D2')

// Seconds of simulated time next to other test files: more than the default 5 s limit.
vi.setConfig({ testTimeout: 60_000 })

describe('sensors on an Uno', () => {
  it('the flame sensor sees a fire that is lit by hand, and not one behind it', () => {
    const { core, run } = start(sensor('flame_sensor', [0, 0.05, 0]), {
      items: [item('fire', { position: [0.5, 0, 0], start: 'hand' })],
    })
    const before = run(300)
    expect(before.a0).toBeGreaterThan(980)
    expect(before.d2).toBe(0)
    expect(core.fireAction('fire', { kind: 'light' })).toBe(true)
    const lit = run(300)
    expect(lit.a0).toBeLessThan(before.a0 - 300)
    expect(lit.d2).toBe(1)
    core.fireAction('fire', { kind: 'put_out' })
    expect(run(300).d2).toBe(0)

    const behind = start(sensor('flame_sensor', [0, 0.05, 0]), {
      items: [item('fire', { position: [-0.5, 0, 0] })],
    })
    expect(behind.run(300).d2).toBe(0)
  })

  it('the MQ-2 rises while smoke collects, and the MQ-135 reads the same smoke', () => {
    for (const id of ['mq2', 'mq135']) {
      const { run } = start(sensor(id, [0.4, 1.4, 0]), {
        items: [item('smoke', { smoke: 1 })],
        roomM: [1, 1, 1.6],
      })
      const early = run(300)
      const late = run(3000)
      expect(late.a0, id).toBeGreaterThan(early.a0 + 50)
      expect(late.fire!.ceilingPpm).toBeGreaterThan(1000)
      expect(late.d2, id).toBe(0)
    }
  })

  it('a project without fire has no fire state', () => {
    expect(start(sensor('mq2', [0, 1, 0]), undefined).run(300).fire).toBeNull()
  })
})

describe('fire and water', () => {
  const tap = createWaterItem({ id: 'tap', kind: 'tap', existing: [], position: [1, 0.3, 0] })
  const nothing = () => new AuditCircuit().add('uno', 'uno', {}, [2, 0, 0])

  it('a hose on the floor under the fire puts it out', () => {
    const { run } = start(
      nothing(),
      { items: [item('fire', { sizeM: 0.1 })] },
      {
        items: [tap],
        hoses: [
          {
            id: 'h',
            from: { kind: 'item', id: 'tap' },
            to: { kind: 'floor', position: [0, 0, 0] },
          },
        ],
      },
    )
    expect(run(300).fire!.items.fire!.burning).toBe(true)
    expect(run(5000).fire!.items.fire!.burning).toBe(false)
  })

  it('spreads to a box, and a box added while running can catch fire too', () => {
    const paper = { material: 'paper', burnSec: 60 } as const
    const fire = item('fire', { sizeM: 0.6 })
    const near = item('box', { id: 'near', position: [0.45, 0, 0], burn: paper })
    const { run, setFire } = start(nothing(), { items: [fire, near] })
    expect(run(200).fire!.items.near).toMatchObject({ burning: false })
    expect(run(3000).fire!.items.near!.burning).toBe(true)
    const late = item('box', { id: 'late', position: [-0.45, 0, 0], burn: paper })
    setFire({ items: [fire, near, late] })
    const after = run(3000).fire!
    expect(after.items.near!.burning).toBe(true)
    expect(after.items.late!.burning).toBe(true)
  })
})
