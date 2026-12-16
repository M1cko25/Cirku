import type { ModelRole, ModelSetup, SceneModel } from '@cirku/project-format'
import type { ModelImportResult, Vec3 } from '@cirku/scene'
import type { WorldObstacleBox } from '@cirku/sim-core'
import type { Platform } from '@cirku/ui'

export const MODEL_FILE_FILTERS = [
  { name: '3D Models (GLB, glTF, OBJ, STL)', extensions: ['glb', 'gltf', 'obj', 'stl'] },
]

export interface PickedModelFile {
  fileName: string
  sourcePath?: string
  bytes: Uint8Array
}

export function deriveModelNameFromFile(
  fileName: string,
  existingModels: readonly SceneModel[],
): string {
  const stem =
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Model'
  const used = new Set(existingModels.map((m) => m.name.trim().toLowerCase()))
  if (!used.has(stem.toLowerCase())) return stem
  let idx = 2
  while (used.has(`${stem} ${idx}`.toLowerCase())) idx++
  return `${stem} ${idx}`
}

export function buildSceneModelFromImport(options: {
  result: ModelImportResult
  existingModels: readonly SceneModel[]
  name?: string
  sourcePath?: string
  role?: ModelRole
  orientationDeg?: Vec3
  id?: string
}): SceneModel {
  const role = options.role ?? options.result.suggestedRole
  const id = options.id ?? crypto.randomUUID()
  const name =
    options.name?.trim() || deriveModelNameFromFile(options.result.fileName, options.existingModels)
  const setup: ModelSetup = {
    surfaces: [],
    mountPoints: [],
    movingParts: [],
    colliders: options.result.colliders.map((c) => ({
      id: c.id,
      min: [...c.min] as [number, number, number],
      max: [...c.max] as [number, number, number],
      kind: role,
    })),
  }

  return {
    id,
    name,
    sourceFileName: options.result.fileName,
    sourcePath: options.sourcePath,
    sourceFormat: options.result.format,
    unitScale: options.result.unitScale,
    glbBase64: options.result.glbBase64,
    transform: {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: 1,
    },
    orientationDeg: options.orientationDeg ?? [0, 0, 0],
    // Room models are locked by default so users don't drag them accidentally (World and Custom Parts v1 C).
    locked: role === 'room',
    visible: true,
    role,
    sizeM: [...options.result.sizeM] as [number, number, number],
    triangleCount: options.result.triangleCount,
    setup,
  }
}

/**
 * Transform local AABB colliders of visible room/obstacle models into world-space
 * `WorldObstacleBox` entries for `WorldSimulation` (HC-SR04 raycasts & PIR occlusion).
 */
export function computeWorldObstaclesForModels(models: readonly SceneModel[]): WorldObstacleBox[] {
  const out: WorldObstacleBox[] = []
  for (const model of models) {
    if (!model.visible || model.role === 'prop') continue
    const [px, py, pz] = model.transform.position
    const s = model.transform.scale > 0 ? model.transform.scale : 1
    const [qx, qy, qz, qw] = model.transform.rotation
    const yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz))
    const cosY = Math.cos(yaw)
    const sinY = Math.sin(yaw)

    const localBoxes =
      model.setup && model.setup.colliders.length > 0
        ? model.setup.colliders
        : [
            {
              id: 'bounds',
              min: [-model.sizeM[0] / 2, 0, -model.sizeM[2] / 2] as [number, number, number],
              max: [model.sizeM[0] / 2, model.sizeM[1], model.sizeM[2] / 2] as [
                number,
                number,
                number,
              ],
              kind: model.role,
            },
          ]

    for (const box of localBoxes) {
      const xs = [box.min[0] * s, box.max[0] * s]
      const ys = [box.min[1] * s, box.max[1] * s]
      const zs = [box.min[2] * s, box.max[2] * s]
      let minX = Infinity
      let minY = Infinity
      let minZ = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      let maxZ = -Infinity
      for (const lx of xs) {
        for (const ly of ys) {
          for (const lz of zs) {
            const wx = px + lx * cosY + lz * sinY
            const wy = py + ly
            const wz = pz - lx * sinY + lz * cosY
            if (wx < minX) minX = wx
            if (wy < minY) minY = wy
            if (wz < minZ) minZ = wz
            if (wx > maxX) maxX = wx
            if (wy > maxY) maxY = wy
            if (wz > maxZ) maxZ = wz
          }
        }
      }
      out.push({
        id: `model:${model.id}:${box.id}`,
        kind: box.kind ?? model.role,
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
        enabled: true,
      })
    }
  }
  return out
}

export function getSidecarPathForModel(sourcePath: string): string {
  return `${sourcePath}.cirku-model.json`
}

export function serializeModelSidecarJson(model: SceneModel): string {
  const payload = {
    schemaVersion: 1,
    name: model.name,
    sourceFileName: model.sourceFileName,
    sourceFormat: model.sourceFormat,
    unitScale: model.unitScale,
    role: model.role,
    orientationDeg: model.orientationDeg,
    sizeM: model.sizeM,
    triangleCount: model.triangleCount,
    setup: model.setup ?? {
      surfaces: [],
      mountPoints: [],
      movingParts: [],
      colliders: [],
    },
  }
  return JSON.stringify(payload, null, 2)
}

export async function saveModelSidecarIfPossible(
  platform: Platform,
  model: SceneModel,
): Promise<boolean> {
  if (!model.sourcePath) return false
  try {
    const sidecarPath = getSidecarPathForModel(model.sourcePath)
    await platform.writeTextFile(sidecarPath, serializeModelSidecarJson(model))
    return true
  } catch {
    // Source folder may be outside granted write scope; settings remain saved inside the .cirku project.
    return false
  }
}

export async function pickModelFileFromDialog(platform: Platform): Promise<PickedModelFile | null> {
  if (platform.kind === 'desktop') {
    const path = await platform.openFileDialog({
      title: 'Import 3D model',
      filters: MODEL_FILE_FILTERS,
    })
    if (!path) return null
    const bytes = await platform.readBinaryFile(path)
    const fileName = path.replace(/\\/g, '/').split('/').pop() ?? 'model.glb'
    return { fileName, sourcePath: path, bytes }
  }

  // In mock / dev:web browser mode, open a native HTML file input if running in a DOM.
  if (typeof document !== 'undefined') {
    return new Promise<PickedModelFile | null>((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.glb,.gltf,.obj,.stl'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) {
          resolve(null)
          return
        }
        const buf = await file.arrayBuffer()
        resolve({ fileName: file.name, bytes: new Uint8Array(buf) })
      }
      input.oncancel = () => resolve(null)
      input.click()
    })
  }

  const path = await platform.openFileDialog({
    title: 'Import 3D model',
    filters: MODEL_FILE_FILTERS,
  })
  if (!path) return null
  const bytes = await platform.readBinaryFile(path)
  const fileName = path.replace(/\\/g, '/').split('/').pop() ?? 'model.glb'
  return { fileName, sourcePath: path, bytes }
}
