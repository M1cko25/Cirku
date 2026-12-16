import { describe, expect, it } from 'vitest'
import { WebIO } from '@gltf-transform/core'
import { partSpecSchema } from '@cirku/parts/spec'
import { buildPartSpecGlb, hexToLinearRgb, injectPinNodes, readPinNodes } from './partSpecGlb'

const spec = partSpecSchema.parse({
  body: { widthMm: 40, depthMm: 20 },
  features: [
    {
      kind: 'header',
      id: 'j1',
      xMm: 0,
      yMm: 5,
      cols: 3,
      gender: 'male',
      pinIds: ['VCC', 'OUT', 'GND'],
    },
    { kind: 'led', id: 'pwr', xMm: 10, yMm: -5 },
    { kind: 'chip', id: 'u1', xMm: -10, yMm: -5, widthMm: 5, depthMm: 5, label: 'MCU' },
  ],
})

describe('spec -> GLB', () => {
  it('writes pin_, light_ and body nodes', async () => {
    const { glbBytes, geometry } = await buildPartSpecGlb(spec)
    expect(glbBytes.byteLength).toBeGreaterThan(100)
    const doc = await new WebIO().readBinary(glbBytes)
    const names = doc
      .getRoot()
      .listNodes()
      .map((n) => n.getName())
    expect(names).toContain('body')
    expect(names).toContain('pin_VCC')
    expect(names).toContain('light_pwr')
    expect(names).toContain('chip_u1')
    expect(geometry.pins.map((p) => p.id)).toEqual(['VCC', 'OUT', 'GND'])
  })

  it('is deterministic', async () => {
    const a = await buildPartSpecGlb(spec)
    const b = await buildPartSpecGlb(spec)
    expect(a.glbBytes).toEqual(b.glbBytes)
  })

  it('replaces pin nodes in a user model', async () => {
    const { glbBytes } = await buildPartSpecGlb(spec)
    const out = await injectPinNodes(glbBytes, [{ id: 'SIG', position: [0.01, 0.02, 0] }])
    const pins = await readPinNodes(out)
    expect(pins).toEqual([{ id: 'SIG', position: [0.01, 0.02, 0] }])
  })

  it('converts sRGB hex to linear', () => {
    const [r, g, b] = hexToLinearRgb('#ffffff')
    expect(r).toBeCloseTo(1)
    expect(g).toBeCloseTo(1)
    expect(b).toBeCloseTo(1)
  })
})
