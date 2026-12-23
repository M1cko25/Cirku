import { movingModelIds } from './movingObjects'
import type {
  Burn,
  BurnMaterial,
  FireItem,
  FireKind,
  FireSettings,
  ProjectDocument,
  SceneModel,
} from './schema'

/** Things that burn at the same time: a fixed limit keeps the frame rate (ADR-106). */
export const MAX_BURNING = 8
/** Boxes that can wait to catch fire. */
export const MAX_BURN_BOXES = 30
/** Width, depth and height of the room the smoke collects in. */
export const DEFAULT_FIRE_ROOM_M: readonly [number, number, number] = [4, 4, 2.5]
export const CANDLE_WIDTH_M = 0.03
/** The wick of a candle, above its bottom. */
export const CANDLE_HEIGHT_M = 0.1
/** A smoke source is a small dish. */
export const SMOKE_SOURCE_WIDTH_M = 0.08
export const DEFAULT_FIRE_DELAY_S = 10
export const DEFAULT_BURN: Burn = { material: 'wood', burnSec: 60 }
export const DEFAULT_BOX_M: readonly [number, number, number] = [0.3, 0.3, 0.3]

const CANDLE_KW = 0.08
/** Heat of a smouldering source: just enough to carry its smoke up. */
const SMOULDER_KW = 0.05
/** Heat output of a burning square metre (wood, paper). */
const KW_PER_M2 = 250
/** Share of the heat that is radiated; the rest rises with the smoke. */
export const RADIATED_SHARE = 0.3

/** Radiant heat that lights a material, kJ per square metre: paper is quick, wood slow. */
export const IGNITION_KJ_PER_M2: Readonly<Record<BurnMaterial, number>> = {
  paper: 20,
  fabric: 40,
  wood: 90,
}
/** A heated thing cools down again in about this time. */
export const HEAT_FADE_S = 60

const KIND_NAMES: Readonly<Record<FireKind, string>> = {
  candle: 'Candle',
  fire: 'Fire',
  smoke: 'Smoke',
  box: 'Box',
}

export function fireItems(fire: FireSettings | undefined): readonly FireItem[] {
  return fire?.items ?? []
}

/** Width on the floor, metres. A box counts as a round fire of the same area. */
export function fireWidthM(item: Pick<FireItem, 'kind' | 'sizeM' | 'boxM'>): number {
  switch (item.kind) {
    case 'candle':
      return CANDLE_WIDTH_M
    case 'smoke':
      return SMOKE_SOURCE_WIDTH_M
    case 'fire':
      return item.sizeM ?? 0.2
    case 'box': {
      const [w, , d] = item.boxM ?? DEFAULT_BOX_M
      return burningWidthM(w, d)
    }
  }
}

/** A round fire with the floor area of a thing of `w` by `d`; the calculation stops at 1 m. */
export function burningWidthM(w: number, d: number): number {
  return Math.min(1, 2 * Math.sqrt((w * d) / Math.PI))
}

/** Heat output of a fire `widthM` across, kW. */
export function firePowerKw(kind: FireKind, widthM: number): number {
  if (kind === 'candle') return CANDLE_KW
  if (kind === 'smoke') return SMOULDER_KW
  return KW_PER_M2 * Math.PI * (widthM / 2) * (widthM / 2)
}

/** Height of the flames of a fire of `kw` (Heskestad), metres. */
export function flameHeightM(kind: FireKind, kw: number, widthM: number): number {
  if (kw <= 0 || kind === 'smoke') return 0
  if (kind === 'candle') return 0.035
  return Math.max(widthM * 0.6, 0.235 * Math.pow(kw, 0.4) - 1.02 * widthM)
}

/** How far from the flame paper still catches fire, metres. */
export function spreadReachM(kw: number): number {
  const needed = IGNITION_KJ_PER_M2.paper / HEAT_FADE_S
  return Math.sqrt((RADIATED_SHARE * kw) / (4 * Math.PI * needed))
}

export function createFireItem(options: {
  id: string
  kind: FireKind
  existing: readonly FireItem[]
  position?: [number, number, number]
}): FireItem {
  const { id, kind, existing, position = [0, 0, 0] } = options
  let n = 1
  while (existing.some((i) => i.name === `${KIND_NAMES[kind]} ${n}`)) n++
  const base = { id, kind, name: `${KIND_NAMES[kind]} ${n}`, position }
  switch (kind) {
    case 'candle':
      return base
    case 'fire':
      return { ...base, sizeM: 0.2, smoke: 0.2 }
    case 'smoke':
      return { ...base, smoke: 0.3 }
    case 'box':
      return { ...base, boxM: [...DEFAULT_BOX_M], burn: { ...DEFAULT_BURN } }
  }
}

/** Something fire can spread to, or a plain box: its place in the world and what it is made of. */
export interface FireBox {
  readonly id: string
  readonly min: readonly [number, number, number]
  readonly max: readonly [number, number, number]
  /** Null for a box that does not burn: it only stands in the way. */
  readonly burn: Burn | null
  /** Stops sound and light. Models do that through their own colliders (`role` obstacle). */
  readonly solid: boolean
}

/** The space an imported model takes up, along the world's axes. */
export function modelBoundsM(model: Pick<SceneModel, 'transform' | 'sizeM'>): {
  min: [number, number, number]
  max: [number, number, number]
} {
  const { position, rotation, scale } = model.transform
  const s = scale > 0 ? scale : 1
  const [qx, qy, qz, qw] = rotation
  const yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz))
  const [c, n] = [Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw))]
  const hx = (s * (model.sizeM[0] * c + model.sizeM[2] * n)) / 2
  const hz = (s * (model.sizeM[0] * n + model.sizeM[2] * c)) / 2
  const [x, y, z] = position
  return { min: [x - hx, y, z - hz], max: [x + hx, y + s * model.sizeM[1], z + hz] }
}

/** Imported models with "Can burn" on. A room and a moving object never burn. */
export function burnableModels(
  project: Pick<ProjectDocument, 'environment'> & {
    readonly scene: { readonly models?: readonly SceneModel[] }
  },
): readonly SceneModel[] {
  const moving = movingModelIds(project.environment.people)
  return (project.scene.models ?? []).filter(
    (m) => m.burn && m.role !== 'room' && m.visible && !moving.has(m.id),
  )
}

/** Every box of the fire simulation, burnable models included. */
export function fireBoxes(project: Parameters<typeof burnableModels>[0]): FireBox[] {
  const boxes: FireBox[] = []
  for (const item of fireItems(project.environment.fire)) {
    if (item.kind !== 'box') continue
    const [w, h, d] = item.boxM ?? DEFAULT_BOX_M
    const [x, y, z] = item.position
    boxes.push({
      id: item.id,
      min: [x - w / 2, y, z - d / 2],
      max: [x + w / 2, y + h, z + d / 2],
      burn: item.canBurn === false ? null : (item.burn ?? DEFAULT_BURN),
      solid: true,
    })
  }
  for (const model of burnableModels(project)) {
    boxes.push({ id: model.id, ...modelBoundsM(model), burn: model.burn!, solid: false })
  }
  return boxes
}
