import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
} from 'three'
import type { Vec3 } from './camera'
import type { ModelBounds } from './modelCache'

const NOOP_RAYCAST = () => {}

/** Material and mesh names matched in LED GLB models (`led_3mm`, `led_5mm`) for runtime lens tinting. */
export const LED_LENS_MATERIAL_NAME = 'M_LED_Lens'
export const LED_LENS_MESH_NAME = 'lens'

interface LedLensAppearance {
  hex: string
  opacity: number
}

export const LED_LENS_APPEARANCE: Readonly<Record<string, LedLensAppearance>> = {
  red: { hex: '#d01f19', opacity: 0.8 },
  green: { hex: '#16a34a', opacity: 0.8 },
  blue: { hex: '#2563eb', opacity: 0.8 },
  yellow: { hex: '#eab308', opacity: 0.82 },
  white: { hex: '#f4f4f5', opacity: 0.68 },
  orange: { hex: '#f97316', opacity: 0.8 },
}

function isColorMaterial(mat: Material): mat is Material & { color: Color; opacity: number } {
  return 'color' in mat && mat.color instanceof Color
}

function tintOneMaterial(
  mat: Material,
  appearance: LedLensAppearance,
  clonedMaterials: Material[],
): Material {
  let target = mat
  if (!mat.userData.cirkuTintCloned) {
    target = mat.clone()
    target.userData.cirkuTintCloned = true
    clonedMaterials.push(target)
  }
  if (isColorMaterial(target)) {
    target.color.set(appearance.hex)
    target.opacity = appearance.opacity
    target.transparent = true
    target.needsUpdate = true
  }
  return target
}

/**
 * Dynamically tint the LED lens material (`M_LED_Lens`, falling back to mesh name `lens`)
 * on an instantiated GLB clone without mutating the shared template material.
 * Any cloned materials are appended to `clonedMaterials` so the caller can dispose them.
 */
export function applyLedLensTint(
  root: Group,
  ledColor: string | undefined,
  clonedMaterials: Material[],
): boolean {
  if (!ledColor) return false
  const appearance = LED_LENS_APPEARANCE[ledColor.trim().toLowerCase()]
  if (!appearance) return false

  let matched = false
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const isLensMesh = obj.name === LED_LENS_MESH_NAME
    if (Array.isArray(obj.material)) {
      let changed = false
      const next = obj.material.map((m) => {
        if (m.name === LED_LENS_MATERIAL_NAME || isLensMesh) {
          changed = true
          matched = true
          return tintOneMaterial(m, appearance, clonedMaterials)
        }
        return m
      })
      if (changed) obj.material = next
    } else if (obj.material.name === LED_LENS_MATERIAL_NAME || isLensMesh) {
      obj.material = tintOneMaterial(obj.material, appearance, clonedMaterials)
      matched = true
    }
  })
  return matched
}

/** High-contrast pin highlight marker positioned on `pin_<id>` GLB nodes when hovering a pin row. */
export function createPinHighlightMarker(): Group {
  const group = new Group()
  group.name = 'cirku-pin-highlight'
  group.visible = false

  const haloGeo = new SphereGeometry(0.0028, 16, 16)
  const haloMat = new MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.7,
    depthTest: false,
    depthWrite: false,
  })
  const halo = new Mesh(haloGeo, haloMat)
  halo.renderOrder = 11
  halo.raycast = NOOP_RAYCAST
  group.add(halo)

  const coreGeo = new SphereGeometry(0.0017, 16, 16)
  const coreMat = new MeshBasicMaterial({
    color: '#e0501f',
    depthTest: false,
    depthWrite: false,
  })
  const core = new Mesh(coreGeo, coreMat)
  core.renderOrder = 12
  core.raycast = NOOP_RAYCAST
  group.add(core)

  return group
}

export function boundsFromStandInSize(size: Vec3): ModelBounds {
  const [w, h, d] = size
  return {
    min: [-w / 2, 0, -d / 2],
    max: [w / 2, h, d / 2],
    size: [w, h, d],
    center: [0, h / 2, 0],
  }
}

/** Light grey stand-in box shown while a GLB model is loading in the background. */
export function createLoadingStandIn(size: Vec3, partInstanceId?: string): Group {
  const [w, h, d] = size
  const group = new Group()
  const geometry = new BoxGeometry(w, h, d)
  const material = new MeshStandardMaterial({
    color: '#d4d4d8',
    roughness: 0.75,
    metalness: 0.05,
    transparent: true,
    opacity: 0.85,
  })
  const mesh = new Mesh(geometry, material)
  mesh.position.set(0, h / 2, 0)
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (partInstanceId) {
    mesh.userData.isPartMesh = true
    mesh.userData.partInstanceId = partInstanceId
  } else {
    mesh.raycast = NOOP_RAYCAST
  }
  group.add(mesh)
  return group
}

/** Red-outlined stand-in box shown when a part's GLB model fails to load. */
export function createErrorStandIn(size: Vec3, partInstanceId: string): Group {
  const [w, h, d] = size
  const group = new Group()
  const boxGeo = new BoxGeometry(w, h, d)
  const fillMat = new MeshStandardMaterial({
    color: '#fecaca',
    roughness: 0.7,
    metalness: 0,
    transparent: true,
    opacity: 0.55,
  })
  const mesh = new Mesh(boxGeo, fillMat)
  mesh.position.set(0, h / 2, 0)
  mesh.userData.isPartMesh = true
  mesh.userData.partInstanceId = partInstanceId
  group.add(mesh)

  const edgesGeo = new EdgesGeometry(boxGeo)
  const edgesMat = new LineBasicMaterial({ color: '#dc2626' })
  const edges = new LineSegments(edgesGeo, edgesMat)
  edges.position.set(0, h / 2, 0)
  edges.raycast = NOOP_RAYCAST
  group.add(edges)
  return group
}

/** Crisp bounding wireframe outline for selected (orange) or hovered (thin grey) parts. */
export function createOutlineBox(
  bounds: ModelBounds,
  color: string,
  opacity = 0.95,
  padding = 0.0016,
): LineSegments {
  const sx = bounds.size[0] + padding * 2
  const sy = bounds.size[1] + padding * 2
  const sz = bounds.size[2] + padding * 2
  const boxGeo = new BoxGeometry(sx, sy, sz)
  const edgesGeo = new EdgesGeometry(boxGeo)
  boxGeo.dispose()

  const material = new LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
  })
  const outline = new LineSegments(edgesGeo, material)
  outline.position.set(bounds.center[0], bounds.center[1], bounds.center[2])
  outline.renderOrder = 4
  outline.raycast = NOOP_RAYCAST
  return outline
}

/** Orange landing footprint rectangle (fill + dashed border) drawn on the seating surface. */
export function createLandingFootprint(bounds: ModelBounds, padding = 0.002): Group {
  const group = new Group()
  const w = Math.max(bounds.size[0] + padding * 2, 0.008)
  const d = Math.max(bounds.size[2] + padding * 2, 0.008)
  const cx = bounds.center[0]
  const cz = bounds.center[2]

  const fillGeo = new PlaneGeometry(w, d)
  const fillMat = new MeshBasicMaterial({
    color: '#e0501f',
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: DoubleSide,
  })
  const fill = new Mesh(fillGeo, fillMat)
  fill.rotation.x = -Math.PI / 2
  fill.position.set(cx, 0.0005, cz)
  fill.renderOrder = 3
  fill.raycast = NOOP_RAYCAST
  group.add(fill)

  const hw = w / 2
  const hd = d / 2
  const borderGeo = new BufferGeometry()
  borderGeo.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        cx - hw,
        0.0008,
        cz - hd,
        cx + hw,
        0.0008,
        cz - hd,
        cx + hw,
        0.0008,
        cz + hd,
        cx - hw,
        0.0008,
        cz + hd,
        cx - hw,
        0.0008,
        cz - hd,
      ],
      3,
    ),
  )
  const borderMat = new LineDashedMaterial({
    color: '#e0501f',
    dashSize: 0.003,
    gapSize: 0.002,
    transparent: true,
    opacity: 0.9,
  })
  const border = new Line(borderGeo, borderMat)
  border.computeLineDistances()
  border.renderOrder = 4
  border.raycast = NOOP_RAYCAST
  group.add(border)

  return group
}

/** Dispose all geometries and materials owned by a procedural visual helper group. */
export function disposeOwnedVisual(root: Group | LineSegments): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh || obj instanceof LineSegments || obj instanceof Line) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose()
      } else {
        obj.material.dispose()
      }
    }
  })
}
