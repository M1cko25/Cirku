import type {
  MovingObjectKind,
  MovingObjectWayBack,
  PersonSpeedPreset,
  SceneModel,
  WalkingPersonRecord,
} from './schema'

export interface MovingObjectKindInfo {
  readonly label: string
  readonly defaultSizeM: number
  readonly minSizeM: number
  readonly maxSizeM: number
  /** What `sizeM` measures, e.g. "4.2 m long". */
  readonly sizeWord: string
  /** Gives off heat by default (PIR sensors react to it). */
  readonly warm: boolean
  readonly wayBack: MovingObjectWayBack
  /** Whether "On the way back" is a choice for this kind. */
  readonly canReverse: boolean
  readonly speeds: Readonly<Record<PersonSpeedPreset, { label: string; mps: number }>>
  readonly defaultSpeed: PersonSpeedPreset
}

/** The presets of World → Moving objects (Moving Objects v1, section B). */
export const MOVING_OBJECT_KINDS: Readonly<Record<MovingObjectKind, MovingObjectKindInfo>> = {
  person: {
    label: 'Person',
    defaultSizeM: 1.7,
    minSizeM: 0.5,
    maxSizeM: 2.2,
    sizeWord: 'tall',
    warm: true,
    wayBack: 'turn',
    canReverse: false,
    speeds: {
      slow: { label: 'Slow walk', mps: 0.7 },
      walk: { label: 'Walk', mps: 1.2 },
      run: { label: 'Run', mps: 2.6 },
    },
    defaultSpeed: 'walk',
  },
  car: {
    label: 'Car',
    defaultSizeM: 4.2,
    minSizeM: 0.2,
    maxSizeM: 6,
    sizeWord: 'long',
    warm: true,
    wayBack: 'reverse',
    canReverse: true,
    speeds: {
      slow: { label: 'Parking', mps: 0.5 },
      walk: { label: 'Slow', mps: 2.8 },
      run: { label: 'Fast', mps: 8.3 },
    },
    defaultSpeed: 'slow',
  },
  ball: {
    label: 'Ball',
    defaultSizeM: 0.22,
    minSizeM: 0.04,
    maxSizeM: 1,
    sizeWord: 'across',
    warm: false,
    wayBack: 'turn',
    canReverse: false,
    speeds: {
      slow: { label: 'Slow roll', mps: 0.5 },
      walk: { label: 'Roll', mps: 1.5 },
      run: { label: 'Fast', mps: 4 },
    },
    defaultSpeed: 'walk',
  },
  model: {
    label: 'Own 3D file',
    defaultSizeM: 0.5,
    minSizeM: 0.02,
    maxSizeM: 10,
    sizeWord: 'longest side',
    warm: false,
    wayBack: 'reverse',
    canReverse: true,
    speeds: {
      slow: { label: 'Slow', mps: 0.5 },
      walk: { label: 'Medium', mps: 1.2 },
      run: { label: 'Fast', mps: 2.6 },
    },
    defaultSpeed: 'walk',
  },
}

export const MAX_MOVING_OBJECT_SPEED_MPS = 20

/** Body used by distance sensors. The origin is on the floor, under the middle; front is +Z. */
export type MovingObjectShape =
  | { readonly kind: 'cylinder'; readonly radiusM: number; readonly heightM: number }
  | { readonly kind: 'sphere'; readonly radiusM: number }
  | {
      readonly kind: 'box'
      readonly widthM: number
      readonly heightM: number
      readonly lengthM: number
    }

export interface ResolvedMovingObject {
  readonly kind: MovingObjectKind
  readonly sizeM: number
  readonly warm: boolean
  readonly wayBack: MovingObjectWayBack
  readonly shape: MovingObjectShape
}

const PERSON_RADIUS_PER_HEIGHT = 0.25 / 1.7
const CAR_WIDTH_PER_LENGTH = 1.8 / 4.2
const CAR_HEIGHT_PER_LENGTH = 1.5 / 4.2

/** Longest side of an imported model as placed in the scene, in metres. */
export function sceneModelLongestSideM(model: Pick<SceneModel, 'sizeM' | 'transform'>): number {
  const scale = model.transform.scale > 0 ? model.transform.scale : 1
  return Math.max(...model.sizeM) * scale
}

/** Fill in the defaults of a moving object and work out its body. */
export function resolveMovingObject(
  record: Pick<WalkingPersonRecord, 'kind' | 'sizeM' | 'warm' | 'wayBack' | 'modelId'>,
  models: readonly Pick<SceneModel, 'id' | 'sizeM' | 'transform'>[] = [],
): ResolvedMovingObject {
  const kind = record.kind ?? 'person'
  const info = MOVING_OBJECT_KINDS[kind]
  const model = kind === 'model' ? models.find((m) => m.id === record.modelId) : undefined
  const sizeM = record.sizeM ?? (model ? sceneModelLongestSideM(model) : info.defaultSizeM)
  const common = {
    kind,
    sizeM,
    warm: record.warm ?? info.warm,
    wayBack: info.canReverse ? (record.wayBack ?? info.wayBack) : info.wayBack,
  }
  switch (kind) {
    case 'person':
      return {
        ...common,
        shape: { kind: 'cylinder', radiusM: sizeM * PERSON_RADIUS_PER_HEIGHT, heightM: sizeM },
      }
    case 'ball':
      return { ...common, shape: { kind: 'sphere', radiusM: sizeM / 2 } }
    case 'car':
      return {
        ...common,
        shape: {
          kind: 'box',
          widthM: sizeM * CAR_WIDTH_PER_LENGTH,
          heightM: sizeM * CAR_HEIGHT_PER_LENGTH,
          lengthM: sizeM,
        },
      }
    case 'model': {
      const longest = model ? Math.max(...model.sizeM) : 0
      const ratio = longest > 0 ? sizeM / longest : 1
      const [w, h, l] = model && longest > 0 ? model.sizeM : [sizeM, sizeM, sizeM]
      return {
        ...common,
        shape: { kind: 'box', widthM: w * ratio, heightM: h * ratio, lengthM: l * ratio },
      }
    }
  }
}

/** Ids of imported models that move as part of a moving object, so they are not also scenery. */
export function movingModelIds(
  people: readonly Pick<WalkingPersonRecord, 'modelId'>[] | undefined,
): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const p of people ?? []) if (p.modelId) ids.add(p.modelId)
  return ids
}

type Point = [number, number, number]

/** Next free name of a kind: "Car 1", "Car 2"… */
export function nextMovingObjectName(
  existing: readonly Pick<WalkingPersonRecord, 'name'>[],
  label: string,
): string {
  const used = new Set(existing.map((p) => p.name.trim().toLowerCase()))
  let idx = 1
  while (used.has(`${label} ${idx}`.toLowerCase())) idx++
  return `${label} ${idx}`
}

/**
 * A new moving object of a kind with its default size, speed and a short path in front of the
 * circuit. People and balls cross from left to right; cars and own files drive towards it.
 */
export function createMovingObject(options: {
  id: string
  kind: MovingObjectKind
  existing: readonly WalkingPersonRecord[]
  name?: string
  model?: Pick<SceneModel, 'id' | 'sizeM' | 'transform'>
}): WalkingPersonRecord {
  const { kind, existing, model } = options
  const info = MOVING_OBJECT_KINDS[kind]
  const cm = (v: number) => Math.round(v * 100) / 100
  const lane = existing.length % 3
  let waypoints: Point[]
  if (kind === 'car' || kind === 'model') {
    const sizeM = model ? sceneModelLongestSideM(model) : info.defaultSizeM
    const x = [0, 2.2, -2.2][lane]!
    const near = cm(0.8 + sizeM / 2)
    waypoints = [
      [x, 0, cm(near + 2.5)],
      [x, 0, near],
    ]
  } else {
    const z = cm((kind === 'ball' ? 0.5 : 0.8) + lane * 0.45)
    waypoints = [
      [-1.2, 0, z],
      [1.2, 0, z],
    ]
  }
  return {
    id: options.id,
    name: options.name ?? nextMovingObjectName(existing, info.label),
    waypoints,
    speedPreset: info.defaultSpeed,
    speedMps: info.speeds[info.defaultSpeed].mps,
    loopMode: 'ping-pong',
    paused: false,
    visible: true,
    kind,
    ...(model ? { modelId: model.id } : {}),
  }
}
