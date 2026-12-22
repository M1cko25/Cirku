import type { PartSpec, SpecFeature } from './schema'

/**
 * Pure `spec.json` -> primitive list (metres, Y up). No three.js here: the scene package turns the
 * primitives into a GLB, and tests can check sizes and pin positions in plain Node.
 */

export type SpecVec3 = readonly [number, number, number]

export interface SpecPrimitive {
  /** glTF node name, e.g. `body`, `chip_u1`, `light_pwr`, `label_title`. */
  readonly name: string
  readonly shape: 'box' | 'cylinder'
  /** Centre of the primitive in metres. */
  readonly center: SpecVec3
  /** Box: [width, height, depth]. Cylinder: [diameter, height, diameter]. Metres. */
  readonly size: SpecVec3
  /** Rotation around +Y in radians. */
  readonly rotationY: number
  readonly color: string
  readonly metallic?: boolean
  /** Emissive primitives become `light_*` nodes driven by behaviours. */
  readonly emissive?: boolean
  readonly extras?: Readonly<Record<string, string | number | boolean>>
}

export interface SpecPinPoint {
  readonly id: string
  /** Wire attach point in metres (part local space). */
  readonly position: SpecVec3
  readonly featureId: string
}

export interface SpecGeometry {
  readonly primitives: readonly SpecPrimitive[]
  readonly pins: readonly SpecPinPoint[]
  /** Bounding box size [width, height, depth] in metres. */
  readonly boundsM: SpecVec3
  readonly triangleCount: number
}

export const BOX_TRIANGLES = 12
export const CYLINDER_SEGMENTS = 16
export const CYLINDER_TRIANGLES = CYLINDER_SEGMENTS * 4

const MM = 0.001
const HEADER_FEMALE_HEIGHT_MM = 8.5
const HEADER_MALE_BASE_MM = 2.5
const HEADER_MALE_PIN_MM = 6
const CHIP_DEFAULT_HEIGHT_MM: Record<'dip' | 'soic' | 'qfp' | 'qfn', number> = {
  dip: 3.5,
  soic: 1.6,
  qfp: 1.4,
  qfn: 0.9,
}
const USB_SIZE_MM: Record<'micro' | 'mini' | 'c' | 'b', SpecVec3> = {
  micro: [7.5, 2.6, 5],
  mini: [7.7, 4, 9],
  c: [8.9, 3.2, 7.3],
  b: [12, 11, 16],
}

function round(v: number): number {
  return Math.round(v * 1e7) / 1e7
}

function rotateOffset(dx: number, dz: number, rad: number): [number, number] {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [dx * c + dz * s, -dx * s + dz * c]
}

/** Default pin id for the 1-based pin `n` of a header or screw terminal. */
export function defaultFeaturePinId(featureId: string, n: number): string {
  return `${featureId}_${n}`
}

/** Pin ids of one header / screw terminal feature (explicit ids first, then defaults). */
export function listFeaturePinIds(feature: SpecFeature): string[] {
  if (feature.kind !== 'header' && feature.kind !== 'screw_terminal') return []
  const count = feature.kind === 'header' ? feature.rows * feature.cols : feature.count
  const ids: string[] = []
  for (let n = 1; n <= count; n++) {
    ids.push(feature.pinIds?.[n - 1] ?? defaultFeaturePinId(feature.id, n))
  }
  return ids
}

/** Every pin id the spec creates, in board order. */
export function listSpecPinIds(spec: PartSpec): string[] {
  return spec.features.flatMap((f) => listFeaturePinIds(f))
}

interface Builder {
  primitives: SpecPrimitive[]
  pins: SpecPinPoint[]
  tris: number
}

function addPrim(b: Builder, prim: SpecPrimitive) {
  b.primitives.push({
    ...prim,
    center: [round(prim.center[0]), round(prim.center[1]), round(prim.center[2])],
    size: [round(prim.size[0]), round(prim.size[1]), round(prim.size[2])],
  })
  b.tris += prim.shape === 'box' ? BOX_TRIANGLES : CYLINDER_TRIANGLES
}

/** Place a feature-local offset (mm) on the board: returns world metres [x, z]. */
function place(feature: SpecFeature, dxMm: number, dzMm: number): [number, number] {
  const rad = (feature.rotationDeg * Math.PI) / 180
  const [rx, rz] = rotateOffset(dxMm, dzMm, rad)
  return [(feature.xMm + rx) * MM, (feature.yMm + rz) * MM]
}

function buildFeature(b: Builder, f: SpecFeature, topMm: number) {
  const rad = (f.rotationDeg * Math.PI) / 180
  const top = topMm * MM
  switch (f.kind) {
    case 'header': {
      const w = f.cols * f.pitchMm
      const d = f.rows * f.pitchMm
      const [cx, cz] = place(f, 0, 0)
      const ids = listFeaturePinIds(f)
      const baseH = f.gender === 'female' ? HEADER_FEMALE_HEIGHT_MM : HEADER_MALE_BASE_MM
      addPrim(b, {
        name: `header_${f.id}`,
        shape: 'box',
        center: [cx, top + (baseH * MM) / 2, cz],
        size: [w * MM, baseH * MM, d * MM],
        rotationY: rad,
        color: '#1b1b1b',
      })
      const tipMm = f.gender === 'female' ? HEADER_FEMALE_HEIGHT_MM : baseH + HEADER_MALE_PIN_MM
      for (let r = 0; r < f.rows; r++) {
        for (let c = 0; c < f.cols; c++) {
          const n = r * f.cols + c
          const dx = (c - (f.cols - 1) / 2) * f.pitchMm
          const dz = (r - (f.rows - 1) / 2) * f.pitchMm
          const [px, pz] = place(f, dx, dz)
          if (f.gender === 'male') {
            addPrim(b, {
              name: `header_${f.id}_pin${n + 1}`,
              shape: 'box',
              center: [px, top + (baseH + HEADER_MALE_PIN_MM / 2) * MM, pz],
              size: [0.64 * MM, HEADER_MALE_PIN_MM * MM, 0.64 * MM],
              rotationY: rad,
              color: '#d4af37',
              metallic: true,
            })
          }
          b.pins.push({
            id: ids[n]!,
            featureId: f.id,
            position: [round(px), round(top + tipMm * MM), round(pz)],
          })
        }
      }
      return
    }
    case 'chip': {
      const h = f.heightMm ?? CHIP_DEFAULT_HEIGHT_MM[f.package]
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `chip_${f.id}`,
        shape: 'box',
        center: [cx, top + (h * MM) / 2, cz],
        size: [f.widthMm * MM, h * MM, f.depthMm * MM],
        rotationY: rad,
        color: '#1a1a1a',
        extras: f.label ? { label: f.label, package: f.package } : { package: f.package },
      })
      return
    }
    case 'usb': {
      const [w, h, d] = USB_SIZE_MM[f.type]
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `usb_${f.id}`,
        shape: 'box',
        center: [cx, top + (h * MM) / 2, cz],
        size: [w * MM, h * MM, d * MM],
        rotationY: rad,
        color: '#c0c4c8',
        metallic: true,
        extras: { type: f.type },
      })
      return
    }
    case 'dc_jack': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `dcjack_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.0055, cz],
        size: [0.009, 0.011, 0.014],
        rotationY: rad,
        color: '#151515',
      })
      return
    }
    case 'button': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `button_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.00175, cz],
        size: [f.sizeMm * MM, 0.0035, f.sizeMm * MM],
        rotationY: rad,
        color: '#202020',
      })
      addPrim(b, {
        name: `ctrl_${f.id}`,
        shape: 'cylinder',
        center: [cx, top + 0.0035 + 0.00075, cz],
        size: [f.sizeMm * 0.55 * MM, 0.0015, f.sizeMm * 0.55 * MM],
        rotationY: rad,
        color: '#3a3a3a',
      })
      return
    }
    case 'potentiometer': {
      const [cx, cz] = place(f, 0, 0)
      const size = f.sizeMm * MM
      const knob = f.style === 'knob'
      const bodyH = 0.0048
      const turnH = knob ? 0.008 : 0.0008
      const turnD = size * (knob ? 0.9 : 0.5)
      addPrim(b, {
        name: `pot_${f.id}`,
        shape: 'box',
        center: [cx, top + bodyH / 2, cz],
        size: [size, bodyH, size],
        rotationY: rad,
        color: knob ? '#2b2b2b' : '#1d4fa8',
      })
      addPrim(b, {
        name: `turn_${f.id}`,
        shape: 'cylinder',
        center: [cx, top + bodyH + turnH / 2, cz],
        size: [turnD, turnH, turnD],
        rotationY: rad,
        color: knob ? '#3a3a3a' : '#c9a227',
        ...(knob ? {} : { metallic: true }),
      })
      // The slot (or the line on a knob) is what turns: the round part looks the same at any angle.
      addPrim(b, {
        name: `ctrl_${f.id}`,
        shape: 'box',
        center: [cx, top + bodyH + turnH + 0.0001, cz],
        size: [turnD * 0.14, 0.0002, turnD * 0.86],
        rotationY: rad,
        color: knob ? '#f4f4f4' : '#3a2f0c',
      })
      return
    }
    case 'led': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `light_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.0003, cz],
        size: [f.sizeMm * MM, 0.0006, f.sizeMm * 0.5 * MM],
        rotationY: rad,
        color: f.color,
        emissive: true,
      })
      return
    }
    case 'crystal': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `crystal_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.00175, cz],
        size: [0.011, 0.0035, 0.0046],
        rotationY: rad,
        color: '#c8ccd0',
        metallic: true,
      })
      return
    }
    case 'screw_terminal': {
      const w = f.count * f.pitchMm
      const [cx, cz] = place(f, 0, 0)
      const ids = listFeaturePinIds(f)
      addPrim(b, {
        name: `terminal_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.005, cz],
        size: [w * MM, 0.01, 0.0075],
        rotationY: rad,
        color: '#1f5fbf',
      })
      for (let n = 0; n < f.count; n++) {
        const dx = (n - (f.count - 1) / 2) * f.pitchMm
        const [px, pz] = place(f, dx, 0)
        addPrim(b, {
          name: `terminal_${f.id}_screw${n + 1}`,
          shape: 'cylinder',
          center: [px, top + 0.01 + 0.00025, pz],
          size: [0.003, 0.0005, 0.003],
          rotationY: rad,
          color: '#b8bcc0',
          metallic: true,
        })
        b.pins.push({ id: ids[n]!, featureId: f.id, position: [round(px), round(top + 0.0105), round(pz)] })
      }
      return
    }
    case 'box': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `box_${f.id}`,
        shape: 'box',
        center: [cx, top + (f.zMm + f.heightMm / 2) * MM, cz],
        size: [f.widthMm * MM, f.heightMm * MM, f.depthMm * MM],
        rotationY: rad,
        color: f.color,
      })
      return
    }
    case 'cylinder': {
      const [cx, cz] = place(f, 0, 0)
      addPrim(b, {
        name: `cylinder_${f.id}`,
        shape: 'cylinder',
        center: [cx, top + (f.zMm + f.heightMm / 2) * MM, cz],
        size: [f.diameterMm * MM, f.heightMm * MM, f.diameterMm * MM],
        rotationY: rad,
        color: f.color,
      })
      return
    }
    case 'label': {
      const [cx, cz] = place(f, 0, 0)
      const w = Math.max(f.sizeMm, f.text.length * f.sizeMm * 0.6)
      addPrim(b, {
        name: `label_${f.id}`,
        shape: 'box',
        center: [cx, top + 0.000025, cz],
        size: [w * MM, 0.00005, f.sizeMm * MM],
        rotationY: rad,
        color: f.color,
        extras: { text: f.text },
      })
      return
    }
  }
}

/** Turn a parsed spec into primitives + pin points (deterministic, metres). */
export function buildSpecGeometry(spec: PartSpec): SpecGeometry {
  const b: Builder = { primitives: [], pins: [], tris: 0 }
  const body = spec.body
  const t = body.thicknessMm * MM
  addPrim(b, {
    name: 'body',
    shape: 'box',
    center: [0, t / 2, 0],
    size: [body.widthMm * MM, t, body.depthMm * MM],
    rotationY: 0,
    color: body.color,
  })
  body.holes.forEach((hole, i) => {
    addPrim(b, {
      name: `hole_${i + 1}`,
      shape: 'cylinder',
      center: [hole.xMm * MM, t / 2, hole.yMm * MM],
      size: [hole.diameterMm * MM, t + 0.0001, hole.diameterMm * MM],
      rotationY: 0,
      color: '#0c0c0c',
    })
  })
  for (const f of spec.features) buildFeature(b, f, body.thicknessMm)

  let minX = Infinity
  let maxX = -Infinity
  let maxY = 0
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of b.primitives) {
    // Conservative: use the rotated footprint's bounding circle for rotated primitives.
    const halfW = p.size[0] / 2
    const halfD = p.size[2] / 2
    const r = p.rotationY === 0 ? null : Math.hypot(halfW, halfD)
    minX = Math.min(minX, p.center[0] - (r ?? halfW))
    maxX = Math.max(maxX, p.center[0] + (r ?? halfW))
    minZ = Math.min(minZ, p.center[2] - (r ?? halfD))
    maxZ = Math.max(maxZ, p.center[2] + (r ?? halfD))
    maxY = Math.max(maxY, p.center[1] + p.size[1] / 2)
  }
  return {
    primitives: b.primitives,
    pins: b.pins,
    boundsM: [round(maxX - minX), round(maxY), round(maxZ - minZ)],
    triangleCount: b.tris,
  }
}

/** Footprint of one board item: where a click on it counts (Custom Controls v1). */
export interface SpecFeatureSpot {
  /** Top centre in metres (part space). */
  readonly position: SpecVec3
  /** Unrotated width and depth. */
  readonly sizeMm: readonly [number, number]
  readonly rotationDeg: number
}

export function getSpecFeatureSpot(spec: PartSpec, featureId: string): SpecFeatureSpot | null {
  const f = spec.features.find((x) => x.id === featureId)
  if (!f) return null
  const b: Builder = { primitives: [], pins: [], tris: 0 }
  buildFeature(b, f, spec.body.thicknessMm)
  if (b.primitives.length === 0) return null
  const [cx, cz] = place(f, 0, 0)
  const rad = (f.rotationDeg * Math.PI) / 180
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  let top = 0
  for (const p of b.primitives) {
    const [lx, lz] = rotateOffset(p.center[0] - cx, p.center[2] - cz, -rad)
    minX = Math.min(minX, lx - p.size[0] / 2)
    maxX = Math.max(maxX, lx + p.size[0] / 2)
    minZ = Math.min(minZ, lz - p.size[2] / 2)
    maxZ = Math.max(maxZ, lz + p.size[2] / 2)
    top = Math.max(top, p.center[1] + p.size[1] / 2)
  }
  const [ox, oz] = rotateOffset((minX + maxX) / 2, (minZ + maxZ) / 2, rad)
  return {
    position: [round(cx + ox), round(top), round(cz + oz)],
    sizeMm: [round((maxX - minX) / MM), round((maxZ - minZ) / MM)],
    rotationDeg: f.rotationDeg,
  }
}

/** The board item under a point (part space, metres), nearest first; `null` = bare board. */
export function findSpecFeatureAt(
  spec: PartSpec,
  point: readonly [number, number, number],
): string | null {
  let best: string | null = null
  let bestDist = Infinity
  for (const f of spec.features) {
    const spot = getSpecFeatureSpot(spec, f.id)
    if (!spot) continue
    const dx = (point[0] - spot.position[0]) / MM
    const dz = (point[2] - spot.position[2]) / MM
    const [lx, lz] = rotateOffset(dx, dz, (-spot.rotationDeg * Math.PI) / 180)
    if (Math.abs(lx) > spot.sizeMm[0] / 2 + 0.3 || Math.abs(lz) > spot.sizeMm[1] / 2 + 0.3) continue
    const dist = Math.hypot(dx, dz)
    if (dist < bestDist) {
      bestDist = dist
      best = f.id
    }
  }
  return best
}
