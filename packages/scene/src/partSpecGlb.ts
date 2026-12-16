import { Document, type Material as GltfMaterial } from '@gltf-transform/core'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import {
  buildSpecGeometry,
  CYLINDER_SEGMENTS,
  type PartSpec,
  type SpecGeometry,
  type SpecPrimitive,
} from '@cirku/parts/spec'
import { createConfiguredWebIO } from './modelImport'

/**
 * Custom Part Builder (step 3.9): `spec.json` -> GLB with the standard node names
 * (`pin_*`, `light_*`, `ctrl_*`). Runs in a worker in the app (`partSpecBuildClient.ts`) and in
 * plain Node in tests (gltf-transform has no DOM dependency).
 */

export interface PartSpecBuildResult {
  glbBytes: Uint8Array
  geometry: SpecGeometry
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function hexToLinearRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ]
}

interface RawMesh {
  positions: Float32Array<ArrayBuffer>
  normals: Float32Array<ArrayBuffer>
  indices: Uint16Array<ArrayBuffer>
}

function boxMesh(w: number, h: number, d: number): RawMesh {
  const x = w / 2
  const y = h / 2
  const z = d / 2
  // 6 faces × 4 verts: [normal, 4 corners counter-clockwise seen from outside]
  const faces: [number[], number[][]][] = [
    [
      [1, 0, 0],
      [
        [x, -y, z],
        [x, -y, -z],
        [x, y, -z],
        [x, y, z],
      ],
    ],
    [
      [-1, 0, 0],
      [
        [-x, -y, -z],
        [-x, -y, z],
        [-x, y, z],
        [-x, y, -z],
      ],
    ],
    [
      [0, 1, 0],
      [
        [-x, y, z],
        [x, y, z],
        [x, y, -z],
        [-x, y, -z],
      ],
    ],
    [
      [0, -1, 0],
      [
        [-x, -y, -z],
        [x, -y, -z],
        [x, -y, z],
        [-x, -y, z],
      ],
    ],
    [
      [0, 0, 1],
      [
        [-x, -y, z],
        [x, -y, z],
        [x, y, z],
        [-x, y, z],
      ],
    ],
    [
      [0, 0, -1],
      [
        [x, -y, -z],
        [-x, -y, -z],
        [-x, y, -z],
        [x, y, -z],
      ],
    ],
  ]
  const positions = new Float32Array(24 * 3)
  const normals = new Float32Array(24 * 3)
  const indices = new Uint16Array(36)
  faces.forEach(([n, corners], f) => {
    corners.forEach((c, i) => {
      positions.set(c, (f * 4 + i) * 3)
      normals.set(n, (f * 4 + i) * 3)
    })
    const o = f * 4
    indices.set([o, o + 1, o + 2, o, o + 2, o + 3], f * 6)
  })
  return { positions, normals, indices }
}

function cylinderMesh(diameter: number, h: number): RawMesh {
  const r = diameter / 2
  const y = h / 2
  const seg = CYLINDER_SEGMENTS
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  // Sides
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2
    const cx = Math.cos(a)
    const cz = Math.sin(a)
    pos.push(cx * r, -y, cz * r, cx * r, y, cz * r)
    nor.push(cx, 0, cz, cx, 0, cz)
  }
  for (let i = 0; i < seg; i++) {
    const o = i * 2
    idx.push(o, o + 1, o + 3, o, o + 3, o + 2)
  }
  // Caps
  for (const [sy, ny] of [
    [y, 1],
    [-y, -1],
  ] as const) {
    const center = pos.length / 3
    pos.push(0, sy, 0)
    nor.push(0, ny, 0)
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2
      pos.push(Math.cos(a) * r, sy, Math.sin(a) * r)
      nor.push(0, ny, 0)
    }
    for (let i = 0; i < seg; i++) {
      const a = center + 1 + i
      if (ny > 0) idx.push(center, a + 1, a)
      else idx.push(center, a, a + 1)
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint16Array(idx),
  }
}

function materialKey(p: SpecPrimitive): string {
  return `${p.color}|${p.metallic ? 1 : 0}|${p.emissive ? p.name : ''}`
}

/** Build a GLB document from already-computed spec geometry. */
export function buildSpecDocument(geometry: SpecGeometry): Document {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('part')
  const root = doc.createNode('part')
  scene.addChild(root)
  const materials = new Map<string, GltfMaterial>()

  for (const prim of geometry.primitives) {
    const key = materialKey(prim)
    let mat = materials.get(key)
    if (!mat) {
      const rgb = hexToLinearRgb(prim.color)
      mat = doc
        .createMaterial(prim.emissive ? `M_Emit_${prim.name}` : `M_${prim.color.slice(1)}`)
        .setBaseColorFactor([rgb[0], rgb[1], rgb[2], 1])
        .setMetallicFactor(prim.metallic ? 0.85 : 0)
        .setRoughnessFactor(prim.metallic ? 0.35 : 0.7)
      if (prim.emissive) mat.setEmissiveFactor([rgb[0] * 0.2, rgb[1] * 0.2, rgb[2] * 0.2])
      materials.set(key, mat)
    }
    const raw =
      prim.shape === 'box'
        ? boxMesh(prim.size[0], prim.size[1], prim.size[2])
        : cylinderMesh(prim.size[0], prim.size[1])
    const primitive = doc
      .createPrimitive()
      .setAttribute(
        'POSITION',
        doc.createAccessor().setType('VEC3').setArray(raw.positions).setBuffer(buffer),
      )
      .setAttribute(
        'NORMAL',
        doc.createAccessor().setType('VEC3').setArray(raw.normals).setBuffer(buffer),
      )
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(raw.indices).setBuffer(buffer))
      .setMaterial(mat)
    const mesh = doc.createMesh(prim.name).addPrimitive(primitive)
    const half = prim.rotationY / 2
    const node = doc
      .createNode(prim.name)
      .setMesh(mesh)
      .setTranslation([prim.center[0], prim.center[1], prim.center[2]])
      .setRotation([0, Math.sin(half), 0, Math.cos(half)])
    if (prim.extras) node.setExtras({ ...prim.extras })
    root.addChild(node)
  }

  for (const pin of geometry.pins) {
    root.addChild(
      doc
        .createNode(`pin_${pin.id}`)
        .setTranslation([pin.position[0], pin.position[1], pin.position[2]]),
    )
  }
  return doc
}

/** `spec.json` -> GLB bytes + geometry summary (pins, bounds, triangles). */
export async function buildPartSpecGlb(spec: PartSpec): Promise<PartSpecBuildResult> {
  const geometry = buildSpecGeometry(spec)
  const doc = buildSpecDocument(geometry)
  const io = createConfiguredWebIO()
  const glbBytes = await io.writeBinary(doc)
  return { glbBytes, geometry }
}

export interface PinPlacement {
  id: string
  position: readonly [number, number, number]
}

/**
 * "Bring a model": write `pin_<id>` nodes into a user GLB at the clicked points (part local metres).
 * Existing `pin_*` nodes are replaced so re-placing a pin moves it.
 */
export async function injectPinNodes(
  glb: Uint8Array,
  pins: readonly PinPlacement[],
): Promise<Uint8Array> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
  const io = createConfiguredWebIO()
  const doc = await io.readBinary(glb)
  const root = doc.getRoot()
  for (const node of root.listNodes()) {
    if (node.getName().startsWith('pin_')) node.dispose()
  }
  const scene = root.getDefaultScene() ?? root.listScenes()[0] ?? doc.createScene('part')
  for (const pin of pins) {
    scene.addChild(
      doc
        .createNode(`pin_${pin.id}`)
        .setTranslation([pin.position[0], pin.position[1], pin.position[2]]),
    )
  }
  return io.writeBinary(doc)
}

/** Pin nodes (`pin_<id>` -> local position) found in a GLB, e.g. when importing a user model. */
export async function readPinNodes(glb: Uint8Array): Promise<PinPlacement[]> {
  await MeshoptDecoder.ready
  const io = createConfiguredWebIO()
  const doc = await io.readBinary(glb)
  const pins: PinPlacement[] = []
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName()
    if (!name.startsWith('pin_') || name.length <= 4) continue
    const p = node.getWorldTranslation()
    pins.push({ id: name.slice(4), position: [p[0], p[1], p[2]] })
  }
  return pins
}

/** Triangle count of a GLB (all triangle-list primitives; strips/fans counted as n - 2). */
export async function countGlbTriangles(glb: Uint8Array): Promise<number> {
  await MeshoptDecoder.ready
  const doc = await createConfiguredWebIO().readBinary(glb)
  let total = 0
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const count = prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION')?.getCount() ?? 0
      const mode = prim.getMode()
      if (mode === 4) total += Math.floor(count / 3)
      else if (mode === 5 || mode === 6) total += Math.max(0, count - 2)
    }
  }
  return total
}
