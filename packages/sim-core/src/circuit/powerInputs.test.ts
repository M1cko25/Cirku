import { describe, expect, it } from 'vitest'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import benchPsuJson from '../../../parts/src/power/bench_psu/part.json'
import buckJson from '../../../parts/src/power/buck_lm2596/part.json'
import reg7805Json from '../../../parts/src/power/regulator_7805/part.json'
import dht22Json from '../../../parts/src/sensors/dht22/part.json'
import { isPowerSourcePin, solveCircuit } from './netSolver'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [benchPsuJson, buckJson, reg7805Json, dht22Json].map((m) => [m.id, m as PartManifest]),
)

function makePart(
  id: string,
  partId: string,
  properties: Record<string, unknown> = {},
): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    properties,
    pinLabels: {},
  }
}

function wire(id: string, a: string, ap: string, b: string, bp: string): Wire {
  return {
    id,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#ef4444',
    bends: [],
  }
}

function pin(partId: string, pinId: string) {
  const m = CATALOG.get(partId)!
  return { m, p: m.pins.find((x) => x.id === pinId)! }
}

describe('power input pins are loads, not voltage sources', () => {
  it('classifies supply outputs and inputs', () => {
    const cases: [string, string, boolean][] = [
      ['buck_lm2596', 'IN_P', false],
      ['buck_lm2596', 'OUT_P', true],
      ['regulator_7805', 'IN', false],
      ['dht22', 'VCC', false],
    ]
    for (const [partId, pinId, expected] of cases) {
      const { m, p } = pin(partId, pinId)
      expect(isPowerSourcePin(m, p), `${partId}.${pinId}`).toBe(expected)
    }
  })

  it('bench supply at 12 V into a buck converter input has no rail conflict (Mico 2026-12-16)', () => {
    const result = solveCircuit({
      parts: [
        makePart('psu', 'bench_psu', { v_set: 12, i_limit: 5 }),
        makePart('buck', 'buck_lm2596'),
      ],
      wires: [
        wire('w1', 'psu', 'positive', 'buck', 'IN_P'),
        wire('w2', 'psu', 'negative', 'buck', 'IN_N'),
      ],
      catalog: CATALOG,
    })
    expect(result.diagnostics.filter((d) => d.code === 'voltage_conflict')).toEqual([])
  })

  it('a 5 V sensor VCC on a 3.3 V supply rail is not reported as a second source', () => {
    const result = solveCircuit({
      parts: [makePart('psu', 'bench_psu', { v_set: 3.3 }), makePart('dht', 'dht22')],
      wires: [
        wire('w1', 'psu', 'positive', 'dht', 'VCC'),
        wire('w2', 'psu', 'negative', 'dht', 'GND'),
      ],
      catalog: CATALOG,
    })
    expect(result.diagnostics.filter((d) => d.code === 'voltage_conflict')).toEqual([])
  })
})
