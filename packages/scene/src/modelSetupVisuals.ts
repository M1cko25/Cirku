import {
  ConeGeometry,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import type { Vec3 } from './camera'

export type ViewportSurfaceMaterial = 'wood' | 'glass' | 'concrete' | 'metal' | 'fabric' | 'plant'

export interface ViewportModelSurface {
  meshName: string
  material: ViewportSurfaceMaterial
}

export interface ViewportModelMountPoint {
  id: string
  name: string
  position: Vec3
  normal: Vec3
}

export interface ViewportModelMovingPart {
  id: string
  name: string
  meshName: string
  kind: 'hinge' | 'slide'
  axis: 'x' | 'y' | 'z'
  min: number
  max: number
  value: number
}

export interface ViewportSceneModelItem {
  id: string
  name: string
  glbBase64: string
  position: Vec3
  rotation: [number, number, number, number]
  scale: number
  visible: boolean
  locked: boolean
  role: 'room' | 'obstacle' | 'prop'
  surfaces?: readonly ViewportModelSurface[]
  mountPoints?: readonly ViewportModelMountPoint[]
  movingParts?: readonly ViewportModelMovingPart[]
}

export const SURFACE_MATERIAL_COLORS: Record<ViewportSurfaceMaterial, string> = {
  wood: '#a47148',
  glass: '#60a5fa',
  concrete: '#9ca3af',
  metal: '#cbd5e1',
  fabric: '#c084fc',
  plant: '#4ade80',
}

/**
 * Apply hinge (rotation in degrees) and slide (translation in metres) moving-part offsets
 * onto matching named meshes inside an imported model's `Group`.
 */
export function applyModelMovingParts(
  root: Group,
  movingParts: readonly ViewportModelMovingPart[],
): void {
  const byMesh = new Map<string, ViewportModelMovingPart>()
  for (const mp of movingParts) {
    byMesh.set(mp.meshName, mp)
  }

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const key = (obj.userData.meshName as string | undefined) || obj.name || obj.parent?.name || ''
    if (!obj.userData.__basePose) {
      obj.userData.__basePose = {
        pos: [obj.position.x, obj.position.y, obj.position.z] as Vec3,
        rot: [obj.rotation.x, obj.rotation.y, obj.rotation.z] as Vec3,
      }
    }
    const base = obj.userData.__basePose as { pos: Vec3; rot: Vec3 }
    obj.position.set(base.pos[0], base.pos[1], base.pos[2])
    obj.rotation.set(base.rot[0], base.rot[1], base.rot[2])

    const mp = byMesh.get(key)
    if (!mp) return
    const axisIdx = mp.axis === 'x' ? 0 : mp.axis === 'y' ? 1 : 2
    if (mp.kind === 'hinge') {
      const rad = (mp.value * Math.PI) / 180
      if (axisIdx === 0) obj.rotation.x = base.rot[0] + rad
      else if (axisIdx === 1) obj.rotation.y = base.rot[1] + rad
      else obj.rotation.z = base.rot[2] + rad
    } else {
      if (axisIdx === 0) obj.position.x = base.pos[0] + mp.value
      else if (axisIdx === 1) obj.position.y = base.pos[1] + mp.value
      else obj.position.z = base.pos[2] + mp.value
    }
  })
}

/**
 * Apply surface material preview tints in Model Setup (caller disposes returned cloned materials).
 */
export function applySurfacePreviewTints(
  root: Group,
  surfaces: readonly ViewportModelSurface[],
  highlightedMeshName: string | null,
  ownedMaterials: Material[],
): void {
  for (const m of ownedMaterials) m.dispose()
  ownedMaterials.length = 0

  const byMesh = new Map<string, ViewportSurfaceMaterial>()
  for (const s of surfaces) byMesh.set(s.meshName, s.material)

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    if (!obj.userData.__origMaterial) {
      obj.userData.__origMaterial = obj.material
    }
    const key = (obj.userData.meshName as string | undefined) || obj.name || obj.parent?.name || ''
    const assigned = byMesh.get(key)
    const isHighlighted = highlightedMeshName !== null && key === highlightedMeshName

    if (!assigned && !isHighlighted) {
      obj.material = obj.userData.__origMaterial as Material | Material[]
      return
    }

    const baseMat = Array.isArray(obj.userData.__origMaterial)
      ? (obj.userData.__origMaterial[0] as Material)
      : (obj.userData.__origMaterial as Material)
    const cloned =
      baseMat && typeof baseMat.clone === 'function'
        ? baseMat.clone()
        : new MeshStandardMaterial({ color: '#cccccc' })

    if (cloned instanceof MeshStandardMaterial) {
      if (assigned) {
        cloned.color.set(SURFACE_MATERIAL_COLORS[assigned])
        if (assigned === 'glass') {
          cloned.transparent = true
          cloned.opacity = 0.45
        } else if (assigned === 'metal') {
          cloned.metalness = 0.75
          cloned.roughness = 0.25
        }
      }
      if (isHighlighted) {
        cloned.emissive.set('#e0501f')
        cloned.emissiveIntensity = 0.35
      }
    }
    ownedMaterials.push(cloned)
    obj.material = cloned
  })
}

/** Create a visible 3D marker pin for a model mount point. */
export function createMountPointMarker(mount: ViewportModelMountPoint): Group {
  const group = new Group()
  group.name = `mount-${mount.id}`
  group.position.set(mount.position[0], mount.position[1], mount.position[2])

  const sphere = new Mesh(
    new SphereGeometry(0.032, 14, 10),
    new MeshBasicMaterial({ color: '#16a34a' }),
  )
  group.add(sphere)

  const normalVec = new Vector3(mount.normal[0], mount.normal[1], mount.normal[2])
  if (normalVec.lengthSq() > 1e-4) {
    normalVec.normalize()
    const cone = new Mesh(
      new ConeGeometry(0.018, 0.06, 10),
      new MeshBasicMaterial({ color: '#15803d' }),
    )
    cone.position.copy(normalVec).multiplyScalar(0.045)
    cone.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), normalVec)
    group.add(cone)
  }

  return group
}
