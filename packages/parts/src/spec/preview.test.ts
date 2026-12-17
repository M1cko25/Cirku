import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildSpecGeometry } from './geometry'
import { encodePng, renderSpecPng, renderSpecPreview } from './preview'
import { partSpecSchema } from './schema'

const spec = partSpecSchema.parse({
  body: { widthMm: 40, depthMm: 25 },
  features: [
    { kind: 'header', id: 'h', xMm: 0, yMm: -9, cols: 6, pinIds: ['A', 'B', 'C', 'D', 'E', 'F'] },
    { kind: 'chip', id: 'u1', xMm: 0, yMm: 2, widthMm: 8, depthMm: 8 },
    { kind: 'led', id: 'pwr', xMm: 14, yMm: 6 },
    { kind: 'cylinder', id: 'cap', xMm: -14, yMm: 6, diameterMm: 6, heightMm: 8 },
  ],
})
const geometry = buildSpecGeometry(spec)

const same = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((v, i) => v === y[i])

describe('spec preview (headless)', () => {
  it('draws the part: pixels covered, one dot per pin inside the image', () => {
    const image = renderSpecPreview(geometry, { width: 200, height: 140 })
    expect(image.rgba).toHaveLength(200 * 140 * 4)
    expect(image.coveredPixels).toBeGreaterThan(3000)
    expect(image.pins.map((p) => p.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
    for (const p of image.pins) {
      expect(p.x).toBeGreaterThan(0)
      expect(p.x).toBeLessThan(200)
      expect(p.y).toBeGreaterThan(0)
      expect(p.y).toBeLessThan(140)
    }
  })

  it('is deterministic and turns with yaw', () => {
    const a = renderSpecPng(geometry, { width: 160, height: 110, yawDeg: 0 })
    const b = renderSpecPng(geometry, { width: 160, height: 110, yawDeg: 0 })
    const c = renderSpecPng(geometry, { width: 160, height: 110, yawDeg: 90 })
    expect(same(a.png, b.png)).toBe(true)
    expect(same(a.png, c.png)).toBe(false)
  })

  it('encodes a valid PNG: signature, size, IEND and pixel data that inflates back', () => {
    const rgba = new Uint8Array(4 * 4 * 3).map((_, i) => i)
    const png = encodePng(4, 3, rgba)
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(png.buffer, png.byteOffset)
    expect(view.getUint32(16)).toBe(4)
    expect(view.getUint32(20)).toBe(3)
    expect(String.fromCharCode(...png.subarray(png.length - 8, png.length - 4))).toBe('IEND')
    const idatLength = view.getUint32(33)
    const raw = unzlibSync(png.subarray(41, 41 + idatLength))
    expect(raw).toHaveLength((4 * 4 + 1) * 3)
    expect(raw[0]).toBe(0)
    expect([...raw.subarray(1, 5)]).toEqual([0, 1, 2, 3])
  })
})
