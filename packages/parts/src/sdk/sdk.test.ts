import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import {
  computeForwardVector,
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  getManifestModelPath,
  getManifestSymbolPath,
  PartBehaviourRegistry,
  partManifestSchema,
  validatePartManifest,
  type BehaviourRng,
  type PartBehaviourModule,
} from './index'

function makeTestRng(seed = 1): BehaviourRng {
  let state = seed >>> 0
  return {
    next() {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      return state / 0x1_0000_0000
    },
    nextInt(maxExclusive: number) {
      return Math.floor(this.next() * maxExclusive)
    },
  }
}

describe('Part SDK v1 — part.json Zod schema', () => {
  it('validates every existing part.json manifest in the library (all 79 parts)', () => {
    expect(partCatalog.size).toBeGreaterThanOrEqual(79)
    const failures: string[] = []
    const unregisteredProps: string[] = []

    for (const [id, manifest] of partCatalog) {
      const result = validatePartManifest(manifest)
      if (!result.ok) {
        failures.push(`${id}: ${result.issues.join('; ')}`)
        continue
      }
      if (result.unregisteredPropertyKeys.length > 0) {
        unregisteredProps.push(`${id}: ${result.unregisteredPropertyKeys.join(', ')}`)
      }
      expect(getManifestModelPath(result.manifest)).toBe('model.glb')
      expect(getManifestSymbolPath(result.manifest)).toBe('symbol.svg')
    }

    expect(failures).toEqual([])
    expect(unregisteredProps).toEqual([])
  })

  it('supports structured 3D model, 2D symbol, and pin position/direction metadata', () => {
    const rich = {
      id: 'custom_sensor_v1',
      name: 'Custom Environmental Sensor',
      category: 'sensors',
      fidelity: 'behavioural',
      description: 'Reads local temperature and humidity over a single digital line.',
      properties: {
        period_s: 2,
      },
      pins: [
        {
          id: 'VCC',
          label: 'VCC',
          type: 'power',
          direction: 'power',
          voltage: 5,
          position3d: [-0.00254, 0, 0],
          position2d: [0, 2.54],
        },
        {
          id: 'DATA',
          label: 'DATA',
          type: 'onewire',
          direction: 'bidirectional',
          voltage: 5,
          position3d: [0, 0, 0],
          position2d: [2.54, 2.54],
        },
        {
          id: 'GND',
          label: 'GND',
          type: 'gnd',
          direction: 'ground',
          voltage: 0,
          position3d: [0.00254, 0, 0],
          position2d: [5.08, 2.54],
        },
      ],
      model: {
        path: 'model.glb',
        boundsM: [0.015, 0.02, 0.008],
        senseNodes: ['sense_temp'],
      },
      symbol: {
        path: 'symbol.svg',
        widthMm: 10,
        heightMm: 12,
        pinAnchors: { VCC: [0, 2.54], DATA: [2.54, 2.54], GND: [5.08, 2.54] },
      },
      thumbnail: 'thumbnail.png',
      datasheet: 'https://example.com/custom-sensor.pdf',
      behaviour: 'custom_sensor_v1',
    }

    const res = validatePartManifest(rich)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(getManifestModelPath(res.manifest)).toBe('model.glb')
    expect(getManifestSymbolPath(res.manifest)).toBe('symbol.svg')
    expect(res.propertyMeta.period_s).toMatchObject({ kind: 'number', label: 'Sample period' })
  })

  it('rejects duplicate pin ids, invalid fidelity, invalid id casing, and bad breadboard anchors', () => {
    const dupPins = partManifestSchema.safeParse({
      id: 'bad_dup',
      name: 'Bad Part',
      category: 'basic',
      fidelity: 'logic-level',
      pins: [
        { id: 'A', label: 'A', type: 'digital' },
        { id: 'A', label: 'A2', type: 'digital' },
      ],
    })
    expect(dupPins.success).toBe(false)

    const badFidelity = partManifestSchema.safeParse({
      id: 'bad_fid',
      name: 'Bad Part',
      category: 'basic',
      fidelity: 'magical',
      pins: [],
    })
    expect(badFidelity.success).toBe(false)

    const badId = partManifestSchema.safeParse({
      id: 'BadPartId',
      name: 'Bad Part',
      category: 'basic',
      fidelity: 'logic-level',
      pins: [],
    })
    expect(badId.success).toBe(false)

    const badBreadboard = partManifestSchema.safeParse({
      id: 'bad_bb',
      name: 'Bad Breadboard',
      category: 'prototyping',
      fidelity: 'logic-level',
      connectivity: {
        kind: 'breadboard',
        columns: 10,
        rowGroups: ['abcde', 'fghij'],
        rails: [],
      },
      pins: [{ id: 'z99', label: 'z99', type: 'anchor' }],
    })
    expect(badBreadboard.success).toBe(false)
  })
})

describe('Part SDK v1 — pure behaviour script interface & registry', () => {
  it('registers and runs a deterministic PartBehaviourModule with environment inputs and visual outputs', () => {
    const tempSensorBehaviour: PartBehaviourModule = {
      partIds: ['dht22'],
      fidelity: 'behavioural',
      create(ctx) {
        const periodS = typeof ctx.properties.period_s === 'number' ? ctx.properties.period_s : 2
        let lastTemp = 0
        return {
          step(inputs) {
            const powered =
              (inputs.pins.VCC?.voltage ?? 0) >= 3.0 && inputs.pins.GND?.level === 'low'
            if (!powered) {
              return { visual: { kind: 'sensor', readings: { powered: false } } }
            }
            lastTemp = inputs.environment.temperatureC
            const voltage = Math.min(5, Math.max(0, lastTemp / 20))
            return {
              analogVoltages: { DATA: voltage },
              visual: {
                kind: 'sensor',
                readings: {
                  temperatureC: lastTemp,
                  humidityPct: inputs.environment.humidityPct,
                  periodS,
                  powered: true,
                },
              },
            }
          },
          reset() {
            lastTemp = 0
          },
        }
      },
    }

    const registry = new PartBehaviourRegistry().register(tempSensorBehaviour)
    expect(registry.has('dht22')).toBe(true)
    expect(registry.listPartIds()).toEqual(['dht22'])
    expect(() => registry.register(tempSensorBehaviour)).toThrow(/already registered/)

    const manifest = partCatalog.get('dht22')!
    const instance = registry.get('dht22')!.create({
      partInstanceId: 'dht-1',
      partId: 'dht22',
      manifest,
      properties: { ...manifest.properties },
      position: [0.1, 0.05, 0.2],
      rotation: [0, 0, 0, 1],
      forward: computeForwardVector([0, 0, 0, 1]),
      rng: makeTestRng(42),
    })

    const out = instance.step({
      timeNs: 1_000_000n,
      dtNs: 1_000_000n,
      pins: {
        VCC: { level: 'high', digital: true, voltage: 5 },
        GND: { level: 'low', digital: false, voltage: 0 },
        DATA: { level: 'pullup_high', digital: true, voltage: 5 },
      },
      environment: { ...DEFAULT_ENVIRONMENT_SAMPLE, temperatureC: 25, humidityPct: 60 },
      world: EMPTY_WORLD_CONTEXT,
      rng: makeTestRng(42),
    })

    expect(out.analogVoltages?.DATA).toBeCloseTo(1.25, 5)
    expect(out.visual).toEqual({
      kind: 'sensor',
      readings: { temperatureC: 25, humidityPct: 60, periodS: 2, powered: true },
    })

    // Forward vector rotation check (90 deg yaw around +Y turns +Z into +X)
    const halfPi = Math.PI / 2
    const rotated = computeForwardVector([0, Math.sin(halfPi / 2), 0, Math.cos(halfPi / 2)])
    expect(rotated[0]).toBeCloseTo(1, 5)
    expect(rotated[1]).toBeCloseTo(0, 5)
    expect(rotated[2]).toBeCloseTo(0, 5)
  })
})
