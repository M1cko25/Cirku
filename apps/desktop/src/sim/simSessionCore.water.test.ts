// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWaterItem, waterDropPose, type WaterSettings } from '@cirku/project-format'
import type { WaterState } from '@cirku/sim-core'
import { describe, expect, it } from 'vitest'
import { AuditCircuit } from './fixtures/outputAudit'
import { SimSessionCore } from './simSessionCore'
import type { SimWorldInput } from './simTypes'

/*
 * Water Simulation v1 through the session core: pumps, valves and sensors wired to an Uno that prints
 * analogRead(A0), D2 and D3 every 100 ms (gas-ir-uno.ino), tanks and hoses in the environment.
 */
const HEX = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/emulators/src/fixtures/gas-ir-uno.hex',
  ),
  'utf8',
)

const tank = createWaterItem({ id: 'tank', kind: 'tank', existing: [], position: [0, 0, 0] })
const pot = createWaterItem({ id: 'pot', kind: 'pot', existing: [], position: [0.5, 0, 0] })
const tap = createWaterItem({ id: 'tap', kind: 'tap', existing: [], position: [-0.5, 0.3, 0] })

function start(circuit: AuditCircuit, water: WaterSettings) {
  const world = (w: WaterSettings) =>
    ({
      environment: { temperatureC: 25, humidityPct: 50, lightLux: 300, water: w },
      scene: { models: [] },
      parts: circuit.parts,
    }) as unknown as SimWorldInput
  const core = new SimSessionCore({
    ...circuit.config([{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }]),
    world: world(water),
  })
  let serial = ''
  let state: WaterState | undefined
  let visuals: Record<string, unknown> = {}
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      core.stepSlices(Math.min(50, ms - t))
      const snap = core.takeSnapshot()
      if (snap.water) state = snap.water
      if (snap.visuals) visuals = snap.visuals as Record<string, unknown>
      for (const c of snap.uart) serial += String.fromCharCode(...c.bytes)
    }
    const m = [...serial.matchAll(/ao (\d+) do (\d) ir (\d)\r\n/g)].at(-1)
    return {
      water: state!,
      a0: Number(m?.[1]),
      d2: Number(m?.[2]),
      d3: Number(m?.[3]),
      visuals,
    }
  }
  return { core, run, setWater: (w: WaterSettings) => core.syncWorld(world(w)) }
}

const uno = () => new AuditCircuit().add('uno', 'uno', {}, [2, 0, 0])
const sensor = (partId: string, pin: string, to: string, at = tank.position) => {
  const pose = waterDropPose(partId, at, [tank, pot])
  const c = uno().add('s', partId, {}, pose?.position ?? at)
  if (pose?.rotation) c.parts.at(-1)!.transform.rotation = pose.rotation
  return c.wire('s.VCC', 'uno.5V').wire('s.GND', 'uno.GND_1').wire(`s.${pin}`, `uno.${to}`)
}

describe('pump, hose and pot', () => {
  const pumpCircuit = () =>
    sensor('soil_module', 'AO', 'A0', pot.position)
      .add('pump', 'pump_mini', {}, [0.05, 0, 0])
      .add('bat', 'battery_aa_2x', {}, [1, 0, 0])
      .wire('bat.positive', 'pump.positive')
      .wire('bat.negative', 'pump.negative')

  it('the tank goes down, the soil gets wet and the soil sensor sees it', () => {
    const { run } = start(pumpCircuit(), {
      items: [tank, pot],
      hoses: [{ id: 'h', from: { kind: 'part', id: 'pump' }, to: { kind: 'item', id: 'pot' } }],
    })
    const early = run(300)
    const late = run(6000)
    expect(late.water.items.tank!.litres).toBeLessThan(early.water.items.tank!.litres - 0.08)
    expect(late.water.hoses.h).toBeGreaterThan(0.9)
    expect(late.water.items.pot!.soilMoisturePct).toBeGreaterThan(40)
    // AO of the module falls when the soil is wetter.
    expect(late.a0).toBeLessThan(early.a0 - 50)
  }, 30_000)
})

describe('valve and float switch', () => {
  it('a 12 V valve fills the tank until the float switch closes', () => {
    const circuit = uno()
      .add('valve', 'water_valve_12v', {}, [-0.3, 0, 0])
      .add('psu', 'bench_psu', { v_set: 12, i_limit: 2 }, [1, 0, 0])
      .add('float', 'float_switch', {}, waterDropPose('float_switch', [0, 0, 0], [tank])!.position)
      .wire('psu.positive', 'valve.positive')
      .wire('psu.negative', 'valve.negative')
      .wire('float.1', 'uno.D2')
      .wire('float.2', 'uno.GND_1')
      .wire('psu.negative', 'uno.GND_2')
    const { run } = start(circuit, {
      items: [tap, tank],
      hoses: [
        { id: 'a', from: { kind: 'item', id: 'tap' }, to: { kind: 'part', id: 'valve' } },
        { id: 'b', from: { kind: 'part', id: 'valve' }, to: { kind: 'item', id: 'tank' } },
      ],
    })
    const early = run(500)
    expect(early.water.hoses.b).toBeCloseTo(6, 3)
    expect((early.visuals.float as { readings: { closed: boolean } }).readings.closed).toBe(false)
    const late = run(6000)
    expect((late.visuals.float as { readings: { closed: boolean } }).readings.closed).toBe(true)
    expect(late.d2).toBe(0)
  }, 30_000)

  it('stays shut without power', () => {
    const { run } = start(uno().add('valve', 'water_valve_12v', {}, [-0.3, 0, 0]), {
      items: [tap, tank],
      hoses: [
        { id: 'a', from: { kind: 'item', id: 'tap' }, to: { kind: 'part', id: 'valve' } },
        { id: 'b', from: { kind: 'part', id: 'valve' }, to: { kind: 'item', id: 'tank' } },
      ],
    })
    expect(run(1000).water.items.tank!.litres).toBe(2.5)
  })
})

describe('sensors on an Uno', () => {
  it('turbidity falls with Add dirt, salinity rises with Add salt', () => {
    const cloudy = start(sensor('turbidity_sensor', 'AO', 'A0').wire('s.DO', 'uno.D2'), {
      items: [tank],
    })
    const clear = cloudy.run(300)
    expect(clear.a0).toBeGreaterThan(840)
    expect(clear.d2).toBe(1)
    expect(cloudy.core.waterAction('tank', { kind: 'dirt', ntu: 2000 })).toBe(true)
    const dirty = cloudy.run(300)
    expect(dirty.a0).toBeLessThan(clear.a0 - 100)
    expect(dirty.d2).toBe(0)

    const salty = start(sensor('salinity_sensor', 'AO', 'A0'), { items: [tank] })
    expect(salty.run(300).a0).toBeLessThan(5)
    salty.core.waterAction('tank', { kind: 'salt', ppt: 35 })
    // 53 mS/cm = 1.2 V.
    expect(salty.run(300).a0).toBeCloseTo((1.204 / 5) * 1023, -1)
  })

  it('level strip, and the leak that empties it', () => {
    const { run, core } = start(sensor('water_level_sensor', 'SIG', 'A0'), {
      items: [{ ...tank, litres: 0.5 } as typeof tank],
    })
    const full = run(300).a0
    expect(full).toBeGreaterThan(200)
    core.waterAction('tank', { kind: 'empty' })
    expect(run(300).a0).toBe(0)
  })

  it('rain switched on during a run pulls the rain sensor LOW', () => {
    const { run, setWater } = start(sensor('rain_sensor', 'DO', 'D2', [3, 0, 0]), { items: [] })
    expect(run(300).d2).toBe(1)
    setWater({ items: [], rain: 'heavy' })
    expect(run(2000).d2).toBe(0)
  })

  it('a slider on a sensor still wins over the pot', () => {
    const { run, core } = start(sensor('soil_module', 'AO', 'A0', pot.position), { items: [pot] })
    const dry = run(300).a0
    core.setSensorValue('s', 'soilMoisturePct', 100)
    expect(run(300).a0).toBeLessThan(dry - 100)
  })
})
