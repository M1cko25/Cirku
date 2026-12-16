import { Box3, Group, Material, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import type { Vec3 } from './camera'
import { base64ToUint8Array } from './modelImportShared'

export interface ModelBounds {
  min: Vec3
  max: Vec3
  size: Vec3
  center: Vec3
}

export interface CachedPartModel {
  url: string
  template: Group
  bounds: ModelBounds
}

const loader = new GLTFLoader()
let meshoptReadyPromise: Promise<void> | null = null
const modelCache = new Map<string, Promise<CachedPartModel>>()

function ensureMeshoptDecoder(): Promise<void> {
  if (!meshoptReadyPromise) {
    meshoptReadyPromise = MeshoptDecoder.ready.then(() => {
      loader.setMeshoptDecoder(MeshoptDecoder)
    })
  }
  return meshoptReadyPromise
}

function computeMeshBounds(root: Group): ModelBounds {
  root.updateMatrixWorld(true)
  const box = new Box3()
  const meshBox = new Box3()
  let hasMesh = false

  root.traverse((obj) => {
    if (obj instanceof Mesh && obj.geometry) {
      if (!obj.geometry.boundingBox) {
        obj.geometry.computeBoundingBox()
      }
      if (obj.geometry.boundingBox) {
        meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld)
        box.union(meshBox)
        hasMesh = true
      }
    }
  })

  if (!hasMesh || box.isEmpty()) {
    return {
      min: [-0.015, 0, -0.015],
      max: [0.015, 0.015, 0.015],
      size: [0.03, 0.015, 0.03],
      center: [0, 0.0075, 0],
    }
  }

  const size = new Vector3()
  const center = new Vector3()
  box.getSize(size)
  box.getCenter(center)

  return {
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
    size: [Math.max(size.x, 0.002), Math.max(size.y, 0.002), Math.max(size.z, 0.002)],
    center: [center.x, center.y, center.z],
  }
}

/** Load and cache a GLB part model by URL. Subsequent calls share the parsed template. */
export function loadPartModel(url: string): Promise<CachedPartModel> {
  const existing = modelCache.get(url)
  if (existing) return existing

  const promise = ensureMeshoptDecoder().then(
    () =>
      new Promise<CachedPartModel>((resolve, reject) => {
        loader.load(
          url,
          (gltf) => {
            const template = gltf.scene
            template.traverse((obj) => {
              if (obj instanceof Mesh) {
                obj.castShadow = true
                obj.receiveShadow = true
              }
            })
            const bounds = computeMeshBounds(template)
            resolve({ url, template, bounds })
          },
          undefined,
          (error) => {
            reject(error instanceof Error ? error : new Error(String(error)))
          },
        )
      }),
  )

  modelCache.set(url, promise)
  return promise
}

/** Parse and cache an embedded base64 GLB (imported room/object model, supports Meshopt). */
export function loadGlbFromBase64(cacheKey: string, glbBase64: string): Promise<CachedPartModel> {
  const key = `glb-b64:${cacheKey}:${glbBase64.length}:${glbBase64.slice(0, 24)}`
  const existing = modelCache.get(key)
  if (existing) return existing

  const promise = ensureMeshoptDecoder().then(async () => {
    const bytes = base64ToUint8Array(glbBase64)
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const gltf = await loader.parseAsync(buffer as ArrayBuffer, '')
    const template = gltf.scene
    template.traverse((obj) => {
      if (obj instanceof Mesh) {
        obj.castShadow = true
        obj.receiveShadow = true
      }
    })
    const bounds = computeMeshBounds(template)
    return { url: key, template, bounds }
  })

  modelCache.set(key, promise)
  return promise
}

/** Clone a cached imported room/object model for scene placement. */
export function instantiateSceneModel(cached: CachedPartModel, modelId: string): Group {
  const clone = cached.template.clone(true)
  clone.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.castShadow = true
      obj.receiveShadow = true
      obj.userData.isSceneModelMesh = true
      obj.userData.sceneModelId = modelId
      obj.userData.meshName = obj.name || obj.parent?.name || 'Mesh'
    }
  })
  return clone
}

/** Clone a cached part model for placement (shares geometries and materials for performance). */
export function instantiatePartModel(cached: CachedPartModel, partInstanceId: string): Group {
  const clone = cached.template.clone(true)
  clone.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.castShadow = true
      obj.receiveShadow = true
      obj.userData.isPartMesh = true
      obj.userData.partInstanceId = partInstanceId
    }
  })
  return clone
}

/** Clone a cached part model with translucent ghost materials (caller disposes cloned materials). */
export function instantiateGhostModel(cached: CachedPartModel): {
  group: Group
  clonedMaterials: Material[]
} {
  const group = cached.template.clone(true)
  const clonedMaterials: Material[] = []
  const noopRaycast = () => {}

  group.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.castShadow = false
      obj.receiveShadow = false
      obj.raycast = noopRaycast
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((mat) => {
          const cloned = mat.clone()
          cloned.transparent = true
          cloned.opacity = 0.55
          cloned.depthWrite = false
          clonedMaterials.push(cloned)
          return cloned
        })
      } else if (obj.material) {
        const cloned = obj.material.clone()
        cloned.transparent = true
        cloned.opacity = 0.55
        cloned.depthWrite = false
        clonedMaterials.push(cloned)
        obj.material = cloned
      }
    }
  })

  return { group, clonedMaterials }
}

/** Clear cached entries (primarily for tests). */
export function clearModelCache(): void {
  modelCache.clear()
}

/** Parse GLB bytes without caching (Part Builder live preview; supports Meshopt). */
export async function parseGlbBytes(bytes: Uint8Array): Promise<Group> {
  await ensureMeshoptDecoder()
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const gltf = await loader.parseAsync(buffer as ArrayBuffer, '')
  return gltf.scene
}
