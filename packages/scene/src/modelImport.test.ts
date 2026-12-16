import { describe, expect, it } from 'vitest'
import { Document, WebIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import {
  computePreviewSizeM,
  convertModelToGlb,
  detectModelFormat,
  formatDimensionsMetres,
  formatTriangleCountWarning,
  MODEL_TRIANGLE_BUDGET_WARNING,
} from './modelImport'

function makeAsciiStlBox(w: number, h: number, d: number, offsetY = 10): Uint8Array {
  // Simple 12-triangle box in ASCII STL from (0, offsetY, 0) to (w, offsetY + h, d)
  const x0 = 0
  const x1 = w
  const y0 = offsetY
  const y1 = offsetY + h
  const z0 = 0
  const z1 = d
  const tris: Array<
    [[number, number, number], [number, number, number], [number, number, number]]
  > = [
    [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y0, z1],
    ],
    [
      [x0, y0, z0],
      [x1, y0, z1],
      [x0, y0, z1],
    ],
    [
      [x0, y1, z0],
      [x1, y1, z1],
      [x1, y1, z0],
    ],
    [
      [x0, y1, z0],
      [x0, y1, z1],
      [x1, y1, z1],
    ],
    [
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
    ],
    [
      [x0, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ],
    [
      [x0, y0, z0],
      [x1, y1, z0],
      [x1, y0, z0],
    ],
    [
      [x0, y0, z0],
      [x0, y1, z0],
      [x1, y1, z0],
    ],
    [
      [x1, y0, z0],
      [x1, y1, z0],
      [x1, y1, z1],
    ],
    [
      [x1, y0, z0],
      [x1, y1, z1],
      [x1, y0, z1],
    ],
    [
      [x0, y0, z0],
      [x0, y0, z1],
      [x0, y1, z1],
    ],
    [
      [x0, y0, z0],
      [x0, y1, z1],
      [x0, y1, z0],
    ],
  ]
  const lines = ['solid box']
  for (const [a, b, c] of tris) {
    lines.push('  facet normal 0 0 1')
    lines.push('    outer loop')
    lines.push(`      vertex ${a[0]} ${a[1]} ${a[2]}`)
    lines.push(`      vertex ${b[0]} ${b[1]} ${b[2]}`)
    lines.push(`      vertex ${c[0]} ${c[1]} ${c[2]}`)
    lines.push('    endloop')
    lines.push('  endfacet')
  }
  lines.push('endsolid box')
  return new TextEncoder().encode(lines.join('\n'))
}

function makeObjRoom(): Uint8Array {
  const obj = [
    'o Floor',
    'v 0 0 0',
    'v 300 0 0',
    'v 300 0 250',
    'v 0 0 250',
    'f 1 2 3',
    'f 1 3 4',
    'o Wall_North',
    'v 0 0 0',
    'v 300 0 0',
    'v 300 240 0',
    'v 0 240 0',
    'f 5 6 7',
    'f 5 7 8',
  ].join('\n')
  return new TextEncoder().encode(obj)
}

async function makeHighPolyGlb(triangleCount: number): Promise<Uint8Array> {
  const doc = new Document()
  const buf = doc.createBuffer()
  const positions = new Float32Array(triangleCount * 9)
  for (let t = 0; t < triangleCount; t++) {
    const base = t * 9
    const x = (t % 200) * 0.01
    const z = Math.floor(t / 200) * 0.01
    positions[base] = x
    positions[base + 1] = 0
    positions[base + 2] = z
    positions[base + 3] = x + 0.008
    positions[base + 4] = 0
    positions[base + 5] = z
    positions[base + 6] = x
    positions[base + 7] = 0.008
    positions[base + 8] = z + 0.008
  }
  const posAcc = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buf)
  const prim = doc.createPrimitive().setAttribute('POSITION', posAcc)
  const mesh = doc.createMesh('DenseMesh').addPrimitive(prim)
  const node = doc.createNode('DenseNode').setMesh(mesh)
  doc.createScene('Scene').addChild(node)
  return new WebIO().writeBinary(doc)
}

describe('modelImport pipeline (3.7)', () => {
  it('detects supported formats and computes live unit size previews', () => {
    expect(detectModelFormat('room.GLB')).toBe('glb')
    expect(detectModelFormat('desk.gltf')).toBe('gltf')
    expect(detectModelFormat('house.obj')).toBe('obj')
    expect(detectModelFormat('enclosure.stl')).toBe('stl')
    expect(detectModelFormat('photo.png')).toBeNull()

    const previewCm = computePreviewSizeM([240, 260, 310], 'cm')
    expect(previewCm).toEqual([2.4, 2.6, 3.1])
    expect(formatDimensionsMetres(previewCm)).toBe('2.40 m × 2.60 m × 3.10 m')
    expect(formatTriangleCountWarning(MODEL_TRIANGLE_BUDGET_WARNING)).toBeNull()
    expect(formatTriangleCountWarning(120_000)).toBe('120 k triangles — may slow the scene')
  })

  it('converts STL to meshopt-compressed GLB with mm->m scaling, floor seating, and units warning', async () => {
    const stlBytes = makeAsciiStlBox(2000, 1000, 500, 50)
    const stages: string[] = []
    const res = await convertModelToGlb({
      fileName: 'workbench.stl',
      bytes: stlBytes,
      unitScale: 'mm',
      onProgress: (stage) => stages.push(stage),
    })

    expect(res.format).toBe('stl')
    expect(res.needsUnitsPrompt).toBe(true)
    expect(res.triangleCount).toBe(12)
    expect(res.sizeM).toEqual([2, 1, 0.5])
    expect(res.compressed).toBe(true)
    expect(res.warnings.some((w) => w.code === 'missing_units')).toBe(true)
    expect(res.colliders.length).toBeGreaterThan(0)
    // Seated on floor Y = 0 and centered on X/Z
    expect(res.colliders[0]?.min[1]).toBeCloseTo(0, 3)
    expect(res.colliders[0]?.min[0]).toBeCloseTo(-1, 3)
    expect(res.colliders[0]?.max[0]).toBeCloseTo(1, 3)
    expect(stages).toContain('compressing')
    expect(stages).toContain('done')

    // Verify output GLB parses cleanly and uses EXT_meshopt_compression
    await MeshoptDecoder.ready
    const io = new WebIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
    const decoded = await io.readBinary(res.glbBytes)
    const extNames = decoded
      .getRoot()
      .listExtensionsUsed()
      .map((e) => e.extensionName)
    expect(extNames).toContain('EXT_meshopt_compression')
  })

  it('converts multi-mesh OBJ with cm->m units, preserves mesh names, and suggests room role', async () => {
    const res = await convertModelToGlb({
      fileName: 'studio.obj',
      bytes: makeObjRoom(),
      unitScale: 'cm',
    })

    expect(res.format).toBe('obj')
    expect(res.needsUnitsPrompt).toBe(true)
    expect(res.sizeM).toEqual([3, 2.4, 2.5])
    expect(res.suggestedRole).toBe('room')
    expect(res.meshNames).toEqual(['Floor', 'Wall_North'])
    expect(res.colliders).toHaveLength(2)
  })

  it('emits triangle budget warning when GLB exceeds 50k triangles', async () => {
    const denseGlb = await makeHighPolyGlb(52_000)
    const res = await convertModelToGlb({
      fileName: 'dense_room.glb',
      bytes: denseGlb,
      compress: false,
    })

    expect(res.triangleCount).toBe(52_000)
    expect(res.needsUnitsPrompt).toBe(false)
    const warn = res.warnings.find((w) => w.code === 'high_triangles')
    expect(warn?.message).toBe('52 k triangles — may slow the scene')
  })
})
