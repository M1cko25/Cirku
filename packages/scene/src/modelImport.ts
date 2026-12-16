import {
  Document,
  Logger,
  WebIO,
  type Accessor,
  type Material as GltfMaterial,
  type Node as GltfNode,
} from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import {
  Box3,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import type { Vec3 } from './camera'

export type ImportSourceFormat = 'glb' | 'gltf' | 'obj' | 'stl'
export type ImportUnitScale = 'mm' | 'cm' | 'm' | 'in'
export type ImportModelRole = 'room' | 'obstacle' | 'prop'
export type ModelImportStage = 'reading' | 'parsing' | 'normalizing' | 'compressing' | 'done'

/** Triangle count threshold above which Cirku warns that a model may slow the 3D scene. */
export const MODEL_TRIANGLE_BUDGET_WARNING = 50_000

/** Multiplier converting one source unit to metres (ADR-006). */
export const UNIT_TO_METRES: Record<ImportUnitScale, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  in: 0.0254,
}

export interface ModelImportWarning {
  code: 'high_triangles' | 'missing_units' | 'compression_skipped'
  message: string
}

export interface ImportedColliderBox {
  id: string
  min: Vec3
  max: Vec3
  kind: string
}

export interface ModelImportOptions {
  fileName: string
  bytes: Uint8Array
  /** Unit scale applied to geometry (required/prompted for STL & OBJ; defaults to `'m'` for glTF/GLB). */
  unitScale?: ImportUnitScale
  /** Extra uniform scale multiplier applied on top of `unitScale` (default: `1`). */
  extraScale?: number
  /** Euler XYZ orientation adjustment in degrees (e.g. `[-90, 0, 0]` for Z-up models). */
  orientationDeg?: Vec3
  /** Apply meshopt compression via `@gltf-transform/functions` + `meshoptimizer` (default: `true`). */
  compress?: boolean
  /** Optional progress callback for Web Worker UI feedback. */
  onProgress?: (stage: ModelImportStage, percent: number, message: string) => void
}

export interface ModelImportResult {
  fileName: string
  format: ImportSourceFormat
  unitScale: ImportUnitScale
  needsUnitsPrompt: boolean
  glbBytes: Uint8Array
  glbBase64: string
  /** Final dimensions `[width, height, depth]` in metres after unit scale & orientation. */
  sizeM: Vec3
  /** Unscaled dimensions `[width, height, depth]` in source units (for instant live unit preview). */
  rawSize: Vec3
  triangleCount: number
  meshNames: string[]
  colliders: ImportedColliderBox[]
  warnings: ModelImportWarning[]
  suggestedRole: ImportModelRole
  compressed: boolean
}

export function detectModelFormat(fileName: string): ImportSourceFormat | null {
  const lower = fileName.trim().toLowerCase()
  if (lower.endsWith('.glb')) return 'glb'
  if (lower.endsWith('.gltf')) return 'gltf'
  if (lower.endsWith('.obj')) return 'obj'
  if (lower.endsWith('.stl')) return 'stl'
  return null
}

export function formatNeedsUnitsPrompt(format: ImportSourceFormat): boolean {
  return format === 'stl' || format === 'obj'
}

export function computePreviewSizeM(
  rawSize: Vec3,
  unitScale: ImportUnitScale,
  extraScale = 1,
): Vec3 {
  const factor = UNIT_TO_METRES[unitScale] * (extraScale > 0 ? extraScale : 1)
  return [
    Math.round(rawSize[0] * factor * 1000) / 1000,
    Math.round(rawSize[1] * factor * 1000) / 1000,
    Math.round(rawSize[2] * factor * 1000) / 1000,
  ]
}

export function formatDimensionsMetres(sizeM: Vec3): string {
  const fmt = (v: number) => (v >= 10 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v.toFixed(3))
  return `${fmt(sizeM[0])} m × ${fmt(sizeM[1])} m × ${fmt(sizeM[2])} m`
}

export function formatTriangleCountWarning(triangleCount: number): string | null {
  if (triangleCount <= MODEL_TRIANGLE_BUDGET_WARNING) return null
  const k = Math.round(triangleCount / 1000)
  return `${k} k triangles — may slow the scene`
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function createConfiguredWebIO(): WebIO {
  return new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  })
}

function copyBufferGeometryToGltfDocument(
  doc: Document,
  scene: ReturnType<Document['createScene']>,
  buffer: ReturnType<Document['createBuffer']>,
  entries: ReadonlyArray<{ name: string; geometry: BufferGeometry; colorHex?: number }>,
): void {
  const defaultMat: GltfMaterial = doc
    .createMaterial('M_Imported_Default')
    .setBaseColorFactor([0.82, 0.84, 0.87, 1])
    .setMetallicFactor(0.05)
    .setRoughnessFactor(0.75)

  const usedNames = new Set<string>()
  entries.forEach((entry, idx) => {
    const geom = entry.geometry.index ? entry.geometry : entry.geometry
    const posAttr = geom.getAttribute('position')
    if (!posAttr || posAttr.count === 0) return

    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals()
    }
    const normAttr = geom.getAttribute('normal')
    const uvAttr = geom.getAttribute('uv')
    const indexAttr = geom.getIndex()

    const posArray = new Float32Array(posAttr.count * 3)
    for (let i = 0; i < posAttr.count; i++) {
      posArray[i * 3] = posAttr.getX(i)
      posArray[i * 3 + 1] = posAttr.getY(i)
      posArray[i * 3 + 2] = posAttr.getZ(i)
    }

    const posAccessor = doc
      .createAccessor(`${entry.name}_pos`)
      .setType('VEC3')
      .setArray(posArray)
      .setBuffer(buffer)

    const prim = doc.createPrimitive().setAttribute('POSITION', posAccessor)

    if (normAttr && normAttr.count === posAttr.count) {
      const normArray = new Float32Array(normAttr.count * 3)
      for (let i = 0; i < normAttr.count; i++) {
        normArray[i * 3] = normAttr.getX(i)
        normArray[i * 3 + 1] = normAttr.getY(i)
        normArray[i * 3 + 2] = normAttr.getZ(i)
      }
      const normAccessor = doc
        .createAccessor(`${entry.name}_norm`)
        .setType('VEC3')
        .setArray(normArray)
        .setBuffer(buffer)
      prim.setAttribute('NORMAL', normAccessor)
    }

    if (uvAttr && uvAttr.count === posAttr.count) {
      const uvArray = new Float32Array(uvAttr.count * 2)
      for (let i = 0; i < uvAttr.count; i++) {
        uvArray[i * 2] = uvAttr.getX(i)
        uvArray[i * 2 + 1] = uvAttr.getY(i)
      }
      const uvAccessor = doc
        .createAccessor(`${entry.name}_uv`)
        .setType('VEC2')
        .setArray(uvArray)
        .setBuffer(buffer)
      prim.setAttribute('TEXCOORD_0', uvAccessor)
    }

    if (indexAttr && indexAttr.count > 0) {
      const needsUint32 = posAttr.count > 65535
      const idxArray = needsUint32
        ? new Uint32Array(indexAttr.count)
        : new Uint16Array(indexAttr.count)
      for (let i = 0; i < indexAttr.count; i++) {
        idxArray[i] = indexAttr.getX(i)
      }
      const idxAccessor = doc
        .createAccessor(`${entry.name}_idx`)
        .setType('SCALAR')
        .setArray(idxArray)
        .setBuffer(buffer)
      prim.setIndices(idxAccessor)
    }

    let mat = defaultMat
    if (entry.colorHex !== undefined) {
      const r = ((entry.colorHex >> 16) & 0xff) / 255
      const g = ((entry.colorHex >> 8) & 0xff) / 255
      const b = (entry.colorHex & 0xff) / 255
      mat = doc
        .createMaterial(`M_${entry.name}`)
        .setBaseColorFactor([r, g, b, 1])
        .setMetallicFactor(0.05)
        .setRoughnessFactor(0.75)
    }
    prim.setMaterial(mat)

    const baseName = entry.name.trim() || `Mesh_${idx + 1}`
    let uniqueName = baseName
    let suffix = 2
    while (usedNames.has(uniqueName)) {
      uniqueName = `${baseName}_${suffix++}`
    }
    usedNames.add(uniqueName)

    const mesh = doc.createMesh(uniqueName).addPrimitive(prim)
    const node = doc.createNode(uniqueName).setMesh(mesh)
    scene.addChild(node)
  })
}

function parseStlToDocument(bytes: Uint8Array, fileName: string): Document {
  const loader = new STLLoader()
  const arrayBuffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(arrayBuffer).set(bytes)
  const geometry = loader.parse(arrayBuffer)
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('Scene')
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'Model'
  copyBufferGeometryToGltfDocument(doc, scene, buffer, [{ name: baseName, geometry }])
  geometry.dispose()
  return doc
}

function parseObjToDocument(bytes: Uint8Array, fileName: string): Document {
  const text = new TextDecoder().decode(bytes)
  const loader = new OBJLoader()
  const group: Group = loader.parse(text)
  group.updateMatrixWorld(true)

  const entries: Array<{ name: string; geometry: BufferGeometry; colorHex?: number }> = []
  let unnamedIdx = 1
  group.traverse((obj) => {
    if (obj instanceof Mesh && obj.geometry) {
      const cloned = obj.geometry.clone()
      cloned.applyMatrix4(obj.matrixWorld)
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material
      const colorHex = mat instanceof MeshStandardMaterial ? mat.color.getHex() : undefined
      entries.push({
        name: obj.name || `${fileName.replace(/\.[^.]+$/, '')}_${unnamedIdx++}`,
        geometry: cloned,
        colorHex,
      })
    }
  })

  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('Scene')
  copyBufferGeometryToGltfDocument(doc, scene, buffer, entries)
  for (const e of entries) e.geometry.dispose()
  return doc
}

function computeNodeWorldMatrix(node: GltfNode): Matrix4 {
  const chain: GltfNode[] = []
  let cur: GltfNode | null = node
  while (cur) {
    chain.push(cur)
    const parent = cur.getParentNode()
    cur = parent
  }
  const world = new Matrix4()
  const local = new Matrix4()
  const t = new Vector3()
  const q = new Quaternion()
  const s = new Vector3()
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i]!
    const tr = n.getTranslation()
    const rt = n.getRotation()
    const sc = n.getScale()
    t.set(tr[0], tr[1], tr[2])
    q.set(rt[0], rt[1], rt[2], rt[3])
    s.set(sc[0], sc[1], sc[2])
    local.compose(t, q, s)
    world.multiply(local)
  }
  return world
}

function countPrimitiveTriangles(
  pos: Accessor | null,
  indices: Accessor | null,
  mode: number,
): number {
  if (!pos) return 0
  // glTF primitive modes: 4 = TRIANGLES, 5 = TRIANGLE_STRIP, 6 = TRIANGLE_FAN
  const count = indices ? indices.getCount() : pos.getCount()
  if (mode === 4) return Math.floor(count / 3)
  if (mode === 5 || mode === 6) return Math.max(0, count - 2)
  return 0
}

function inspectDocumentGeometry(
  doc: Document,
  extraTransform: Matrix4,
): {
  bounds: Box3
  triangleCount: number
  meshNames: string[]
  meshBoxes: Array<{ name: string; box: Box3 }>
} {
  const totalBox = new Box3()
  let triangleCount = 0
  const meshNames: string[] = []
  const seenNames = new Set<string>()
  const meshBoxes: Array<{ name: string; box: Box3 }> = []
  const v = new Vector3()

  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const nodeName = node.getName() || mesh.getName() || `Mesh_${meshBoxes.length + 1}`
    if (!seenNames.has(nodeName)) {
      seenNames.add(nodeName)
      meshNames.push(nodeName)
    }

    const worldMat = extraTransform.clone().multiply(computeNodeWorldMatrix(node))
    const nodeBox = new Box3()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      triangleCount += countPrimitiveTriangles(pos, idx, prim.getMode())
      if (!pos) continue
      const arr = pos.getArray()
      if (!arr) continue
      for (let i = 0; i < pos.getCount(); i++) {
        v.set(arr[i * 3]!, arr[i * 3 + 1]!, arr[i * 3 + 2]!).applyMatrix4(worldMat)
        nodeBox.expandByPoint(v)
        totalBox.expandByPoint(v)
      }
    }
    if (!nodeBox.isEmpty()) {
      meshBoxes.push({ name: nodeName, box: nodeBox })
    }
  }

  return { bounds: totalBox, triangleCount, meshNames, meshBoxes }
}

function roundVec3(v: Vec3): Vec3 {
  return [
    Math.round(v[0] * 10000) / 10000,
    Math.round(v[1] * 10000) / 10000,
    Math.round(v[2] * 10000) / 10000,
  ]
}

/**
 * Pure, deterministic 3D model conversion & validation pipeline:
 * converts GLB, glTF, OBJ, or STL bytes -> centered, floor-seated, meshopt-compressed GLB.
 *
 * Works identically inside a browser Web Worker and in headless Node Vitest tests.
 */
export async function convertModelToGlb(options: ModelImportOptions): Promise<ModelImportResult> {
  const format = detectModelFormat(options.fileName)
  if (!format) {
    throw new Error(
      `Unsupported model format for "${options.fileName}". Supported formats: GLB, glTF, OBJ, STL.`,
    )
  }

  const needsUnitsPrompt = formatNeedsUnitsPrompt(format)
  const unitScale: ImportUnitScale = options.unitScale ?? (needsUnitsPrompt ? 'mm' : 'm')
  const extraScale = options.extraScale && options.extraScale > 0 ? options.extraScale : 1
  const orientationDeg: Vec3 = options.orientationDeg ?? [0, 0, 0]
  const compress = options.compress ?? true

  options.onProgress?.('parsing', 15, `Parsing ${format.toUpperCase()} geometry…`)

  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
  const io = createConfiguredWebIO()

  let doc: Document
  if (format === 'glb') {
    doc = await io.readBinary(options.bytes)
  } else if (format === 'gltf') {
    const text = new TextDecoder().decode(options.bytes)
    const json = JSON.parse(text) as Record<string, unknown>
    doc = await io.readJSON({ json: json as never, resources: {} })
  } else if (format === 'stl') {
    doc = parseStlToDocument(options.bytes, options.fileName)
  } else {
    doc = parseObjToDocument(options.bytes, options.fileName)
  }

  options.onProgress?.('normalizing', 45, 'Computing dimensions, orientation, and seating plane…')

  const euler = new Euler(
    (orientationDeg[0] * Math.PI) / 180,
    (orientationDeg[1] * Math.PI) / 180,
    (orientationDeg[2] * Math.PI) / 180,
    'XYZ',
  )
  const orientQuat = new Quaternion().setFromEuler(euler)
  const orientMatrix = new Matrix4().makeRotationFromQuaternion(orientQuat)

  // Measure raw size (with orientation applied, before unit scaling) for live unit preview
  const rawInspect = inspectDocumentGeometry(doc, orientMatrix)
  if (rawInspect.bounds.isEmpty() || rawInspect.triangleCount === 0) {
    throw new Error(`No 3D mesh geometry found in "${options.fileName}".`)
  }
  const rawSizeVec = new Vector3()
  rawInspect.bounds.getSize(rawSizeVec)
  const rawSize: Vec3 = roundVec3([rawSizeVec.x, rawSizeVec.y, rawSizeVec.z])

  // Compute combined scale & seating-plane offset (centered on X/Z, bottom at Y = 0)
  const scaleFactor = UNIT_TO_METRES[unitScale] * extraScale
  const scaledMin = rawInspect.bounds.min.clone().multiplyScalar(scaleFactor)
  const scaledMax = rawInspect.bounds.max.clone().multiplyScalar(scaleFactor)
  const centerX = (scaledMin.x + scaledMax.x) / 2
  const centerZ = (scaledMin.z + scaledMax.z) / 2
  const bottomY = scaledMin.y

  const scene =
    doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0] ?? doc.createScene('Scene')
  const existingRoots = scene.listChildren()
  const wrapper = doc
    .createNode('cirku_import_root')
    .setScale([scaleFactor, scaleFactor, scaleFactor])
    .setRotation([orientQuat.x, orientQuat.y, orientQuat.z, orientQuat.w])
    .setTranslation([-centerX, -bottomY, -centerZ])

  for (const child of existingRoots) {
    scene.removeChild(child)
    wrapper.addChild(child)
  }
  scene.addChild(wrapper)

  // Re-inspect final normalized geometry & per-mesh colliders in metres
  const finalInspect = inspectDocumentGeometry(doc, new Matrix4())
  const finalSizeVec = new Vector3()
  finalInspect.bounds.getSize(finalSizeVec)
  const sizeM: Vec3 = roundVec3([
    Math.max(finalSizeVec.x, 0.001),
    Math.max(finalSizeVec.y, 0.001),
    Math.max(finalSizeVec.z, 0.001),
  ])

  const suggestedRole: ImportModelRole =
    Math.max(sizeM[0], sizeM[1], sizeM[2]) >= 1.5 ? 'room' : 'obstacle'

  // Build local-space AABB colliders (per mesh up to 24 meshes, else overall box)
  const colliders: ImportedColliderBox[] = []
  if (finalInspect.meshBoxes.length > 0 && finalInspect.meshBoxes.length <= 24) {
    finalInspect.meshBoxes.forEach((mb, idx) => {
      colliders.push({
        id: `col-${idx + 1}`,
        min: roundVec3([mb.box.min.x, mb.box.min.y, mb.box.min.z]),
        max: roundVec3([mb.box.max.x, mb.box.max.y, mb.box.max.z]),
        kind: suggestedRole,
      })
    })
  } else {
    colliders.push({
      id: 'col-1',
      min: roundVec3([
        finalInspect.bounds.min.x,
        finalInspect.bounds.min.y,
        finalInspect.bounds.min.z,
      ]),
      max: roundVec3([
        finalInspect.bounds.max.x,
        finalInspect.bounds.max.y,
        finalInspect.bounds.max.z,
      ]),
      kind: suggestedRole,
    })
  }

  const warnings: ModelImportWarning[] = []
  const triWarn = formatTriangleCountWarning(finalInspect.triangleCount)
  if (triWarn) {
    warnings.push({ code: 'high_triangles', message: triWarn })
  }
  if (format === 'stl') {
    warnings.push({ code: 'missing_units', message: 'STL has no units' })
  } else if (format === 'obj') {
    warnings.push({ code: 'missing_units', message: 'OBJ has no units' })
  }

  let compressed = false
  if (compress) {
    options.onProgress?.('compressing', 75, 'Applying Meshopt compression…')
    try {
      doc.setLogger(new Logger(Logger.Verbosity.SILENT))
      doc.createExtension(EXTMeshoptCompression).setRequired(true)
      await doc.transform(
        dedup(),
        weld(),
        prune(),
        meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      )
      compressed = true
    } catch {
      warnings.push({
        code: 'compression_skipped',
        message: 'Meshopt compression skipped; saved standard GLB.',
      })
    }
  }

  const glbBytes = await io.writeBinary(doc)
  const glbBase64 = uint8ArrayToBase64(glbBytes)

  options.onProgress?.('done', 100, 'Conversion complete')

  return {
    fileName: options.fileName,
    format,
    unitScale,
    needsUnitsPrompt,
    glbBytes,
    glbBase64,
    sizeM,
    rawSize,
    triangleCount: finalInspect.triangleCount,
    meshNames: finalInspect.meshNames,
    colliders,
    warnings,
    suggestedRole,
    compressed,
  }
}
