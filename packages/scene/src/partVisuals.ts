import {
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
} from 'three'
import type { Vec3 } from './camera'
import type { ModelBounds } from './modelCache'

const NOOP_RAYCAST = () => {}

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
