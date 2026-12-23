import type {
  PlantPot,
  WaterEnd,
  WaterHose,
  WaterItem,
  WaterItemKind,
  WaterRain,
  WaterSettings,
  WaterTank,
} from './schema'

/** Library parts that take part in the water (Water Simulation v1, ADR-104). */
export const WATER_PUMP_PART_ID = 'pump_mini'
export const WATER_VALVE_PART_ID = 'water_valve_12v'
export const WATER_FLOW_PART_ID = 'water_flow_sensor'
export const ULTRASONIC_PART_ID = 'ultrasonic_hcsr04'

/** Parts a hose can start at. */
const HOSE_SOURCE_PARTS: ReadonlySet<string> = new Set([
  WATER_PUMP_PART_ID,
  WATER_VALVE_PART_ID,
  WATER_FLOW_PART_ID,
])
/** Parts that sit in the line: one hose in, one hose out. */
const HOSE_INLINE_PARTS: ReadonlySet<string> = new Set([WATER_VALVE_PART_ID, WATER_FLOW_PART_ID])
/** Parts that stand on the bottom of a tank when they are dropped into it. */
const TANK_BOTTOM_PARTS: ReadonlySet<string> = new Set([
  WATER_PUMP_PART_ID,
  'water_level_sensor',
  'turbidity_sensor',
  'salinity_sensor',
])
const SOIL_PARTS: ReadonlySet<string> = new Set(['soil_module', 'soil_probe'])

export const isHoseSourcePart = (partId: string): boolean => HOSE_SOURCE_PARTS.has(partId)
export const isHoseInlinePart = (partId: string): boolean => HOSE_INLINE_PARTS.has(partId)

/** Rain in millimetres per (rain) hour. */
export const RAIN_MM_PER_HOUR: Readonly<Record<WaterRain, number>> = {
  off: 0,
  light: 2,
  medium: 10,
  heavy: 50,
}
export const DEFAULT_RAIN_HOUR_SEC = 60

/** The HC-SR04 sits this far above the rim, so a full tank is still beyond its 2 cm minimum. */
export const SENSOR_HOLDER_CLEARANCE_M = 0.03
/** Rotation of a part in the sensor holder: its front (+Z) looks straight down. */
export const FACING_DOWN: [number, number, number, number] = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]

/** Share of a pot's soil that can hold water. */
const SOIL_POROSITY = 0.4

type Vec3 = readonly [number, number, number]

export function tankAreaM2(tank: Pick<WaterTank, 'shape' | 'widthM' | 'depthM'>): number {
  return tank.shape === 'round'
    ? Math.PI * (tank.widthM / 2) * (tank.widthM / 2)
    : tank.widthM * tank.depthM
}

export function tankCapacityL(
  tank: Pick<WaterTank, 'shape' | 'widthM' | 'depthM' | 'heightM'>,
): number {
  return tankAreaM2(tank) * tank.heightM * 1000
}

/** Water depth in metres for `litres` in this tank. */
export function tankDepthM(tank: WaterTank, litres: number): number {
  return Math.min(tank.heightM, Math.max(0, litres) / 1000 / tankAreaM2(tank))
}

export function potAreaM2(pot: Pick<PlantPot, 'widthM'>): number {
  return Math.PI * (pot.widthM / 2) * (pot.widthM / 2)
}

/** Litres of water that take the soil from dry to soaked. */
export function potCapacityL(pot: Pick<PlantPot, 'widthM' | 'heightM'>): number {
  return potAreaM2(pot) * pot.heightM * 0.9 * SOIL_POROSITY * 1000
}

export function waterItems(water: WaterSettings | undefined): readonly WaterItem[] {
  return water?.items ?? []
}

export function hasWater(water: WaterSettings | undefined): boolean {
  return waterItems(water).length > 0 || (water?.rain ?? 'off') !== 'off'
}

/** Whether `x`, `z` is above the inside of a tank or pot (`marginM` widens it). */
export function overWaterItem(item: WaterItem, x: number, z: number, marginM = 0): boolean {
  if (item.kind === 'tap') return false
  const dx = x - item.position[0]
  const dz = z - item.position[2]
  if (item.kind === 'pot' || item.shape === 'round') {
    return Math.hypot(dx, dz) <= item.widthM / 2 + marginM
  }
  return Math.abs(dx) <= item.widthM / 2 + marginM && Math.abs(dz) <= item.depthM / 2 + marginM
}

/** The tank or pot a point is in (or right above: a sensor on the rim), highest one first. */
export function waterContainerAt(
  items: readonly WaterItem[],
  position: Vec3,
): Exclude<WaterItem, { kind: 'tap' }> | null {
  let best: Exclude<WaterItem, { kind: 'tap' }> | null = null
  for (const item of items) {
    if (item.kind === 'tap' || !overWaterItem(item, position[0], position[2])) continue
    const above = position[1] - item.position[1]
    if (above < -0.001 || above > item.heightM + 0.1) continue
    if (!best || item.position[1] > best.position[1]) best = item
  }
  return best
}

export interface WaterPose {
  readonly itemId: string
  readonly position: [number, number, number]
  /** Only for parts the tank turns (the HC-SR04 in the sensor holder). */
  readonly rotation?: [number, number, number, number]
}

/**
 * Where a part goes when it is dropped over a tank or a pot, or null when the water has no say:
 * pumps and probes stand on the bottom, a float switch hangs near the rim, an HC-SR04 clicks into
 * the sensor holder facing down, and a soil sensor stands in the soil.
 */
export function waterDropPose(
  partId: string,
  position: Vec3,
  items: readonly WaterItem[],
): WaterPose | null {
  const over = items
    .filter((i) => overWaterItem(i, position[0], position[2]))
    .sort((a, b) => b.position[1] - a.position[1])[0]
  if (!over || over.kind === 'tap') return null
  const [ix, iy, iz] = over.position
  if (over.kind === 'pot') {
    if (!SOIL_PARTS.has(partId)) return null
    // The module lies on the soil; the bare probe is pushed in.
    return { itemId: over.id, position: [position[0], iy + over.heightM * 0.9, position[2]] }
  }
  if (partId === ULTRASONIC_PART_ID) {
    if (over.sensorHolder === false) return null
    return {
      itemId: over.id,
      position: [ix, iy + over.heightM + SENSOR_HOLDER_CLEARANCE_M, iz],
      rotation: [...FACING_DOWN],
    }
  }
  if (TANK_BOTTOM_PARTS.has(partId)) {
    return { itemId: over.id, position: [position[0], iy, position[2]] }
  }
  if (partId === 'float_switch') {
    return { itemId: over.id, position: [position[0], iy + over.heightM * 0.8, position[2]] }
  }
  return null
}

export interface CreateWaterItemOptions {
  readonly id: string
  readonly kind: WaterItemKind
  readonly existing: readonly WaterItem[]
  readonly position?: [number, number, number]
}

const KIND_NAMES: Readonly<Record<WaterItemKind, string>> = {
  tank: 'Tank',
  pot: 'Pot',
  tap: 'Tap',
}

/** A new tank, pot or tap with sensible sizes. */
export function createWaterItem(options: CreateWaterItemOptions): WaterItem {
  const { id, kind, existing } = options
  const names = new Set(existing.map((i) => i.name))
  let n = 1
  while (names.has(`${KIND_NAMES[kind]} ${n}`)) n++
  const base = {
    id,
    name: `${KIND_NAMES[kind]} ${n}`,
    position: options.position ?? ([existing.length * 0.35, 0, -0.35] as [number, number, number]),
  }
  if (kind === 'tank') {
    return {
      kind,
      ...base,
      shape: 'box',
      widthM: 0.2,
      depthM: 0.12,
      heightM: 0.15,
      litres: 2.5,
      sensorHolder: true,
    }
  }
  if (kind === 'pot') {
    return { kind, ...base, widthM: 0.14, heightM: 0.12, soilMoisturePct: 30, drying: 'slow' }
  }
  return { kind, ...base, flowLpm: 6, open: true }
}

/** Same hose end (floor ends are never "the same"). */
export function sameHoseEnd(a: WaterEnd, b: WaterEnd): boolean {
  return a.kind !== 'floor' && b.kind !== 'floor' && a.kind === b.kind && a.id === b.id
}

export interface HosePartRef {
  readonly id: string
  readonly partId: string
}

/** Why a hose cannot be drawn, in words for the user, or null when it can. */
export function hoseProblem(
  hose: Pick<WaterHose, 'from' | 'to'>,
  items: readonly WaterItem[],
  parts: readonly HosePartRef[],
  others: readonly WaterHose[],
): string | null {
  const { from, to } = hose
  const itemOf = (end: WaterEnd) =>
    end.kind === 'item' ? items.find((i) => i.id === end.id) : undefined
  const partOf = (end: WaterEnd) =>
    end.kind === 'part' ? parts.find((p) => p.id === end.id) : undefined

  if (from.kind === 'floor') return 'A hose starts at a pump, a tap, a valve or a tank.'
  if (from.kind === 'item') {
    const item = itemOf(from)
    if (!item) return `There is no tank or tap "${from.id}".`
    if (item.kind === 'pot') return 'A hose cannot start at a plant pot.'
  } else {
    const part = partOf(from)
    if (!part) return `There is no part "${from.id}".`
    if (!isHoseSourcePart(part.partId)) return 'This part has no hose connection.'
  }
  if (to.kind === 'item') {
    const item = itemOf(to)
    if (!item) return `There is no tank or pot "${to.id}".`
    if (item.kind === 'tap') return 'A hose cannot end at a tap.'
  } else if (to.kind === 'part') {
    const part = partOf(to)
    if (!part) return `There is no part "${to.id}".`
    if (!isHoseInlinePart(part.partId)) {
      return part.partId === WATER_PUMP_PART_ID
        ? 'The mini pump sucks in the water it stands in. Put it in a tank instead.'
        : 'A hose can only end at a tank, a pot, a valve, a flow sensor or the floor.'
    }
  }
  if (sameHoseEnd(from, to)) return 'A hose cannot end where it starts.'
  // A tank can have several outlets; a pump, tap, valve or flow sensor has one.
  const oneOut = from.kind === 'part' || itemOf(from)?.kind === 'tap'
  if (oneOut && others.some((h) => sameHoseEnd(h.from, from))) {
    return 'There is already a hose on this outlet.'
  }
  if (to.kind === 'part' && others.some((h) => sameHoseEnd(h.to, to))) {
    return 'There is already a hose on this inlet.'
  }
  // Following the line must not come back to its start (valve -> flow sensor -> valve).
  let end: WaterEnd = to
  for (let hops = 0; end.kind === 'part' && hops <= others.length; hops++) {
    if (sameHoseEnd(end, from)) return 'This hose would make a loop.'
    const next = others.find((h) => sameHoseEnd(h.from, end))
    if (!next) break
    end = next.to
  }
  return null
}

/** Drops hoses whose tank, tap or part is gone; the same object when nothing changed. */
export function pruneHoses(
  water: WaterSettings | undefined,
  partIds: ReadonlySet<string>,
): WaterSettings | undefined {
  if (!water?.hoses?.length) return water
  const itemIds = new Set(waterItems(water).map((i) => i.id))
  const alive = (end: WaterEnd) =>
    end.kind === 'floor' || (end.kind === 'item' ? itemIds.has(end.id) : partIds.has(end.id))
  const hoses = water.hoses.filter((h) => alive(h.from) && alive(h.to))
  return hoses.length === water.hoses.length ? water : { ...water, hoses }
}
