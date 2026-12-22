import { describe, expect, it } from 'vitest'
import {
  buildSpecGeometry,
  createBlankPartSpec,
  createDefaultSpecFeature,
  findSpecFeatureAt,
  getPartSpecJsonSchema,
  getSpecFeatureSpot,
  listSpecPinIds,
  parsePartSpec,
  partSpecSchema,
} from './index'

describe('spec.json DSL', () => {
  it('fills defaults for a minimal spec', () => {
    const r = parsePartSpec({ body: { widthMm: 68.6, depthMm: 53.4 } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.spec.body.thicknessMm).toBe(1.6)
    expect(r.spec.body.color).toBe('#1f6f3f')
    expect(r.spec.features).toEqual([])
  })

  it('rejects oversized boards and duplicate feature ids with readable issues', () => {
    const r = parsePartSpec({
      body: { widthMm: 900, depthMm: 20 },
      features: [
        { kind: 'led', id: 'a', xMm: 0, yMm: 0 },
        { kind: 'led', id: 'a', xMm: 1, yMm: 0 },
      ],
    })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.issues.some((i) => i.startsWith('body.widthMm'))).toBe(true)
  })

  it('flags more pin ids than header pins', () => {
    const r = parsePartSpec({
      body: { widthMm: 20, depthMm: 20 },
      features: [{ kind: 'header', id: 'j1', xMm: 0, yMm: 0, cols: 2, pinIds: ['A', 'B', 'C'] }],
    })
    expect(r.ok).toBe(false)
  })

  it('creates header pins with explicit and default ids at the socket tops', () => {
    const r = parsePartSpec({
      body: { widthMm: 30, depthMm: 20 },
      features: [
        { kind: 'header', id: 'j1', xMm: 0, yMm: 5, cols: 3, pinIds: ['VCC', 'GND'] },
        { kind: 'screw_terminal', id: 't1', xMm: 0, yMm: -5, count: 2 },
      ],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(listSpecPinIds(r.spec)).toEqual(['VCC', 'GND', 'j1_3', 't1_1', 't1_2'])
    const g = buildSpecGeometry(r.spec)
    const vcc = g.pins.find((p) => p.id === 'VCC')!
    // 3 pins at 2.54 mm pitch centred on x = 0 -> first pin at -2.54 mm; female header top 1.6 + 8.5 mm.
    expect(vcc.position[0]).toBeCloseTo(-0.00254, 6)
    expect(vcc.position[1]).toBeCloseTo(0.0101, 6)
    expect(vcc.position[2]).toBeCloseTo(0.005, 6)
  })

  it('rotates feature offsets around the feature centre', () => {
    const r = parsePartSpec({
      body: { widthMm: 30, depthMm: 30 },
      features: [{ kind: 'header', id: 'j', xMm: 0, yMm: 0, cols: 2, rotationDeg: 90 }],
    })
    if (!r.ok) throw new Error('spec should parse')
    const [a, b] = buildSpecGeometry(r.spec).pins
    expect(a!.position[0]).toBeCloseTo(0, 6)
    expect(Math.abs(a!.position[2] - b!.position[2])).toBeCloseTo(0.00254, 6)
  })

  it('is deterministic and names LED nodes light_<id>', () => {
    const spec = createBlankPartSpec()
    spec.features.push(createDefaultSpecFeature('led', 'pwr'))
    spec.features.push(createDefaultSpecFeature('button', 'rst'))
    const a = buildSpecGeometry(spec)
    const b = buildSpecGeometry(spec)
    expect(a).toEqual(b)
    expect(a.primitives.some((p) => p.name === 'light_pwr' && p.emissive)).toBe(true)
    expect(a.primitives.some((p) => p.name === 'ctrl_rst')).toBe(true)
    expect(a.boundsM[0]).toBeCloseTo(0.05, 6)
    expect(a.triangleCount).toBeGreaterThan(0)
  })

  it('every default feature parses', () => {
    for (const kind of [
      'header',
      'chip',
      'usb',
      'dc_jack',
      'button',
      'led',
      'crystal',
      'screw_terminal',
      'box',
      'cylinder',
      'label',
    ] as const) {
      const spec = createBlankPartSpec()
      spec.features.push(createDefaultSpecFeature(kind, 'f1'))
      expect(parsePartSpec(spec).ok).toBe(true)
    }
  })

  it('exports a JSON Schema for AI tools and Blender scripts', () => {
    const schema = getPartSpecJsonSchema()
    expect(schema.type).toBe('object')
    expect(JSON.stringify(schema)).toContain('screw_terminal')
  })
})

describe('board items as click spots (Custom Controls v1)', () => {
  const spec = partSpecSchema.parse({
    body: { widthMm: 60, depthMm: 40 },
    features: [
      { kind: 'button', id: 'b1', xMm: -10, yMm: 5, sizeMm: 6 },
      { kind: 'box', id: 'bar', xMm: 10, yMm: 0, widthMm: 12, depthMm: 4, heightMm: 3, rotationDeg: 90 },
    ],
  })

  it('gives the footprint and the top of an item', () => {
    const spot = getSpecFeatureSpot(spec, 'bar')!
    expect(spot.sizeMm[0]).toBeCloseTo(12)
    expect(spot.sizeMm[1]).toBeCloseTo(4)
    expect(spot.position[0]).toBeCloseTo(0.01)
    expect(spot.position[1]).toBeCloseTo(0.0046)
    expect(getSpecFeatureSpot(spec, 'nope')).toBeNull()
  })

  it('finds the item under a click', () => {
    expect(findSpecFeatureAt(spec, [-0.01, 0.005, 0.005])).toBe('b1')
    expect(findSpecFeatureAt(spec, [0.01, 0.004, 0.005])).toBe('bar')
    expect(findSpecFeatureAt(spec, [0.015, 0.004, 0])).toBeNull()
  })

  it('builds a potentiometer whose slot turns by itself', () => {
    const board = partSpecSchema.parse({
      body: { widthMm: 40, depthMm: 30 },
      features: [
        { kind: 'potentiometer', id: 'rv1', xMm: 5, yMm: 0 },
        { kind: 'potentiometer', id: 'rv2', xMm: -10, yMm: 0, style: 'knob', sizeMm: 12 },
      ],
    })
    const names = buildSpecGeometry(board).primitives.map((p) => p.name)
    for (const id of ['rv1', 'rv2']) {
      expect(names).toEqual(expect.arrayContaining([`pot_${id}`, `turn_${id}`, `ctrl_${id}`]))
    }
    const spot = getSpecFeatureSpot(board, 'rv2')!
    expect(spot.sizeMm[0]).toBeCloseTo(12)
    expect(findSpecFeatureAt(board, [0.005, spot.position[1], 0])).toBe('rv1')
  })
})
