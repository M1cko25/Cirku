import type { SimVec3, WaterSample, WorldObstacleHit } from '@cirku/parts/sdk'
import {
  DEFAULT_RAIN_HOUR_SEC,
  isHoseInlinePart,
  overWaterItem,
  potAreaM2,
  potCapacityL,
  RAIN_MM_PER_HOUR,
  sameHoseEnd,
  tankAreaM2,
  tankCapacityL,
  tankDepthM,
  waterContainerAt,
  WATER_PUMP_PART_ID,
  WATER_VALVE_PART_ID,
  type WaterHose,
  type WaterItem,
  type WaterLeak,
  type WaterRain,
  type WaterSettings,
  type WaterTank,
} from '@cirku/project-format'

/**
 * Calculated water (Water Simulation v1, ADR-104): every tank knows its litres, cloudiness and
 * salt, and water moves along the hoses in small fixed steps. No particles, no randomness: the
 * same project and the same user actions give the same levels on every PC.
 */

/** Simulated time of one water step. */
export const WATER_STEP_NS = 10_000_000n

/** Puddles spread out this thin on the floor. */
export const PUDDLE_DEPTH_M = 0.003

const GRAVITY = 9.81
/** Discharge factor of a small opening. */
const DISCHARGE = 0.6
/** Inside diameter of a hose at a tank's outlet, metres. */
const HOSE_BORE_M = 0.008
const LEAK_HOLE_M = 0.005
const DRIP_LPM = 0.1
/** A tank's outlet sits this far above its bottom. */
const OUTLET_HEIGHT_M = 0.005
/** The pump needs this much water around it. */
const PUMP_MIN_DEPTH_M = 0.005
const DRYING_PCT_PER_MIN = { off: 0, slow: 0.5, fast: 5 } as const

/** A placed part as the water sees it. */
export interface WaterPartRef {
  readonly id: string
  readonly partId: string
  readonly position: SimVec3
  readonly properties?: Readonly<Record<string, unknown>>
}

/** What the parts do to the water right now. */
export interface WaterPartInputs {
  /** Pump speed as a fraction of its rated speed. */
  pumpSpeed(partInstanceId: string): number
  /** 0 = closed, 1 = open. */
  valveOpening(partInstanceId: string): number
}

export interface WaterItemState {
  litres: number
  ntu: number
  saltPpt: number
  /** Pots only. */
  soilMoisturePct: number
  leak: WaterLeak
  /** Taps only. */
  open: boolean
}

export interface WaterPuddle {
  readonly id: string
  readonly x: number
  readonly z: number
  readonly litres: number
  readonly radiusM: number
}

/** Plain data for the 3D view, the World panel and the display copy of the world. */
export interface WaterState {
  readonly rain: WaterRain
  readonly items: Readonly<Record<string, Readonly<WaterItemState>>>
  /** Litres per minute in each hose. */
  readonly hoses: Readonly<Record<string, number>>
  readonly puddles: readonly WaterPuddle[]
}

/** What the user does to a tank, pot or tap while running. */
export type WaterAction =
  | { readonly kind: 'add'; readonly litres: number }
  | { readonly kind: 'empty' }
  | { readonly kind: 'dirt'; readonly ntu: number }
  | { readonly kind: 'salt'; readonly ppt: number }
  | { readonly kind: 'leak'; readonly leak: WaterLeak }
  | { readonly kind: 'tap'; readonly open: boolean }

interface FlowPath {
  readonly hoseIds: readonly string[]
  readonly source:
    | { readonly kind: 'pump'; readonly part: WaterPartRef }
    | { readonly kind: 'tank'; readonly id: string }
    | { readonly kind: 'tap'; readonly id: string }
  readonly inline: readonly WaterPartRef[]
  readonly sink:
    | { readonly kind: 'item'; readonly id: string }
    | { readonly kind: 'floor'; readonly position: SimVec3 }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function round(v: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(v * f) / f
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Litres per minute through a round opening `headM` below the surface. */
export function orificeLpm(diameterM: number, headM: number): number {
  if (headM <= 0) return 0
  const area = Math.PI * (diameterM / 2) * (diameterM / 2)
  return DISCHARGE * area * Math.sqrt(2 * GRAVITY * headM) * 1000 * 60
}

/** Pump flow: rated flow x speed, falling to nothing at its highest lift. */
export function pumpFlowLpm(
  ratedLph: number,
  maxLiftM: number,
  speed: number,
  liftM: number,
): number {
  if (speed <= 0 || maxLiftM <= 0) return 0
  const lift = Math.max(0, liftM)
  return (ratedLph / 60) * Math.min(1.25, speed) * Math.max(0, 1 - lift / maxLiftM)
}

/** Water that leaves a tank or pot reaches the floor in front of it, where it can be seen. */
function frontOf(item: Exclude<WaterItem, { kind: 'tap' }>): [number, number] {
  const deep = item.kind === 'tank' && item.shape === 'box' ? item.depthM : item.widthM
  return [item.position[0], item.position[2] + deep / 2 + 0.02]
}

function numberProp(part: WaterPartRef, key: string, fallback: number): number {
  const v = part.properties?.[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export class WaterSimulation {
  #settings: WaterSettings
  #parts: readonly WaterPartRef[]
  #items = new Map<string, WaterItem>()
  #state = new Map<string, WaterItemState>()
  #puddles = new Map<string, { x: number; z: number; litres: number }>()
  #hoseLpm = new Map<string, number>()
  #partLpm = new Map<string, number>()
  #paths: FlowPath[] = []
  #containerByPart = new Map<string, string | null>()
  #leakConfig = new Map<string, WaterLeak>()
  #tapConfig = new Map<string, boolean>()

  constructor(settings: WaterSettings | undefined, parts: readonly WaterPartRef[] = []) {
    this.#settings = settings ?? {}
    this.#parts = parts
    this.#rebuild()
  }

  get rain(): WaterRain {
    return this.#settings.rain ?? 'off'
  }

  /** Millimetres of rain per simulated second. */
  get rainMmPerS(): number {
    return RAIN_MM_PER_HOUR[this.rain] / (this.#settings.rainHourSec ?? DEFAULT_RAIN_HOUR_SEC)
  }

  /** Where hoses pour on the floor right now, for putting out fires. */
  floorJets(): { x: number; z: number; lpm: number }[] {
    const jets: { x: number; z: number; lpm: number }[] = []
    for (const { sink, hoseIds } of this.#paths) {
      const lpm = this.#hoseLpm.get(hoseIds[0]!) ?? 0
      if (sink.kind === 'floor' && lpm > 0) {
        jets.push({ x: sink.position[0], z: sink.position[2], lpm })
      }
    }
    return jets
  }

  get isEmpty(): boolean {
    return this.#items.size === 0 && this.rain === 'off'
  }

  /** Pumps with a hose move water; the others keep refilling "Drying soil" curves (ADR-083). */
  hasHose(partInstanceId: string): boolean {
    return (this.#settings.hoses ?? []).some(
      (h) => h.from.kind === 'part' && h.from.id === partInstanceId,
    )
  }

  /** Live edits from the World panel: levels carry on, new tanks start from their settings. */
  update(settings: WaterSettings | undefined, parts: readonly WaterPartRef[] = this.#parts): void {
    this.#settings = settings ?? {}
    this.#parts = parts
    this.#rebuild()
  }

  /** Back to the start values. */
  reset(): void {
    this.#state.clear()
    this.#puddles.clear()
    this.#leakConfig.clear()
    this.#tapConfig.clear()
    this.#rebuild()
  }

  #rebuild(): void {
    this.#items = new Map(
      [...(this.#settings.items ?? [])]
        .sort((a, b) => compareAscii(a.id, b.id))
        .map((i) => [i.id, i]),
    )
    for (const id of [...this.#state.keys()]) if (!this.#items.has(id)) this.#state.delete(id)
    for (const item of this.#items.values()) {
      const leak = item.kind === 'tank' ? (item.leak ?? 'off') : 'off'
      const open = item.kind === 'tap' ? item.open !== false : false
      const state = this.#state.get(item.id)
      if (!state) {
        this.#state.set(item.id, {
          litres: item.kind === 'tank' ? Math.min(item.litres, tankCapacityL(item)) : 0,
          ntu: item.kind === 'tank' ? (item.ntu ?? 0) : 0,
          saltPpt: item.kind === 'tank' ? (item.saltPpt ?? 0) : 0,
          soilMoisturePct: item.kind === 'pot' ? item.soilMoisturePct : 0,
          leak,
          open,
        })
      } else {
        // The buttons of a run win until the setting itself is changed.
        if (this.#leakConfig.get(item.id) !== leak) state.leak = leak
        if (this.#tapConfig.get(item.id) !== open) state.open = open
        if (item.kind === 'tank') state.litres = Math.min(state.litres, tankCapacityL(item))
      }
      this.#leakConfig.set(item.id, leak)
      this.#tapConfig.set(item.id, open)
    }
    const items = [...this.#items.values()]
    this.#containerByPart = new Map(
      this.#parts.map((p) => [p.id, waterContainerAt(items, p.position)?.id ?? null]),
    )
    this.#paths = this.#buildPaths()
    this.#hoseLpm = new Map((this.#settings.hoses ?? []).map((h) => [h.id, 0]))
    this.#partLpm.clear()
  }

  #buildPaths(): FlowPath[] {
    const hoses = [...(this.#settings.hoses ?? [])].sort((a, b) => compareAscii(a.id, b.id))
    const partById = new Map(this.#parts.map((p) => [p.id, p]))
    const paths: FlowPath[] = []
    for (const first of hoses) {
      let source: FlowPath['source'] | null = null
      if (first.from.kind === 'item') {
        const item = this.#items.get(first.from.id)
        if (item?.kind === 'tank') source = { kind: 'tank', id: item.id }
        if (item?.kind === 'tap') source = { kind: 'tap', id: item.id }
      } else if (first.from.kind === 'part') {
        const part = partById.get(first.from.id)
        if (part?.partId === WATER_PUMP_PART_ID) source = { kind: 'pump', part }
      }
      if (!source) continue

      const hoseIds: string[] = []
      const inline: WaterPartRef[] = []
      let sink: FlowPath['sink'] | null = null
      let hose: WaterHose | undefined = first
      while (hose && hoseIds.length <= hoses.length) {
        hoseIds.push(hose.id)
        const to: WaterHose['to'] = hose.to
        if (to.kind === 'floor') sink = { kind: 'floor', position: to.position }
        else if (to.kind === 'item')
          sink = this.#items.has(to.id) ? { kind: 'item', id: to.id } : null
        else {
          const part = partById.get(to.id)
          if (!part || !isHoseInlinePart(part.partId)) break
          inline.push(part)
          // An open end pours on the floor under the part.
          sink = { kind: 'floor', position: part.position }
          hose = hoses.find((h) => sameHoseEnd(h.from, to))
          continue
        }
        break
      }
      if (sink) paths.push({ hoseIds, source, inline, sink })
    }
    return paths
  }

  #surfaceY(tank: WaterTank): number {
    return tank.position[1] + tankDepthM(tank, this.#state.get(tank.id)!.litres)
  }

  /** Height of the open end of a hose. */
  #sinkY(sink: FlowPath['sink']): number {
    if (sink.kind === 'floor') return Math.max(0, sink.position[1]) + 0.01
    const item = this.#items.get(sink.id)!
    return item.kind === 'tap' ? item.position[1] : item.position[1] + item.heightM + 0.01
  }

  #flowOf(path: FlowPath, inputs: WaterPartInputs): { lpm: number; tankId: string | null } {
    let opening = 1
    for (const part of path.inline) {
      if (part.partId === WATER_VALVE_PART_ID) {
        opening *= clamp(inputs.valveOpening(part.id), 0, 1)
      }
    }
    if (opening <= 0) return { lpm: 0, tankId: null }
    if (path.source.kind === 'tap') {
      const tap = this.#items.get(path.source.id)
      const open = this.#state.get(path.source.id)?.open ?? false
      return { lpm: tap?.kind === 'tap' && open ? tap.flowLpm * opening : 0, tankId: null }
    }
    const endY = this.#sinkY(path.sink)
    if (path.source.kind === 'tank') {
      const tank = this.#items.get(path.source.id)
      if (tank?.kind !== 'tank') return { lpm: 0, tankId: null }
      const outletY = tank.position[1] + OUTLET_HEIGHT_M
      const lpm = orificeLpm(HOSE_BORE_M, this.#surfaceY(tank) - Math.max(endY, outletY))
      return { lpm: lpm * opening, tankId: tank.id }
    }
    const { part } = path.source
    const tank = this.#items.get(this.#containerByPart.get(part.id) ?? '')
    if (tank?.kind !== 'tank') return { lpm: 0, tankId: null }
    const surface = this.#surfaceY(tank)
    if (surface - part.position[1] < PUMP_MIN_DEPTH_M) return { lpm: 0, tankId: tank.id }
    const lpm = pumpFlowLpm(
      numberProp(part, 'flow_l_per_h', 100),
      numberProp(part, 'lift_m', 0.8),
      inputs.pumpSpeed(part.id),
      endY - surface,
    )
    return { lpm: lpm * opening, tankId: tank.id }
  }

  #puddle(id: string, x: number, z: number, litres: number): void {
    if (litres <= 0) return
    const p = this.#puddles.get(id)
    if (p) p.litres += litres
    else this.#puddles.set(id, { x, z, litres })
  }

  #pour(sinkId: string, litres: number, ntu: number, saltPpt: number): void {
    const item = this.#items.get(sinkId)
    const state = this.#state.get(sinkId)
    if (!item || !state || litres <= 0) return
    if (item.kind === 'tank') {
      const total = state.litres + litres
      state.ntu = (state.ntu * state.litres + ntu * litres) / total
      state.saltPpt = (state.saltPpt * state.litres + saltPpt * litres) / total
      const capacity = tankCapacityL(item)
      state.litres = Math.min(capacity, total)
      this.#puddle(item.id, ...frontOf(item), total - capacity)
    } else if (item.kind === 'pot') {
      const capacity = potCapacityL(item)
      const total = (state.soilMoisturePct / 100) * capacity + litres
      state.soilMoisturePct = Math.min(100, (total / capacity) * 100)
      this.#puddle(item.id, ...frontOf(item), total - capacity)
    }
  }

  /** Advance the water by `dtS` simulated seconds. */
  step(dtS: number, inputs: WaterPartInputs): void {
    if (dtS <= 0 || this.isEmpty) return
    const minutes = dtS / 60

    // 1. Hoses: flows come from the levels at the start of the step.
    const flows = this.#paths.map((path) => ({ path, ...this.#flowOf(path, inputs) }))
    this.#partLpm.clear()
    for (const { path, lpm, tankId } of flows) {
      let litres = lpm * minutes
      let ntu = 0
      let salt = 0
      if (tankId !== null) {
        const from = this.#state.get(tankId)!
        litres = Math.min(litres, from.litres)
        ntu = from.ntu
        salt = from.saltPpt
        from.litres -= litres
      }
      const actual = litres / minutes
      for (const id of path.hoseIds) this.#hoseLpm.set(id, actual)
      for (const part of path.inline) this.#partLpm.set(part.id, actual)
      if (path.sink.kind === 'item') this.#pour(path.sink.id, litres, ntu, salt)
      else {
        const [x, , z] = path.sink.position
        this.#puddle(`hose:${path.hoseIds.at(-1)}`, x, z, litres)
      }
    }

    // 2. Rain, leaks and drying soil.
    const rainMm = this.rainMmPerS * dtS
    for (const item of this.#items.values()) {
      const state = this.#state.get(item.id)!
      if (item.kind === 'tank') {
        if (rainMm > 0 && !item.lid) this.#pour(item.id, rainMm * tankAreaM2(item), 0, 0)
        if (state.leak !== 'off') {
          const head = tankDepthM(item, state.litres) - (item.leakHeightM ?? 0.01)
          const lpm =
            head <= 0 ? 0 : state.leak === 'drip' ? DRIP_LPM : orificeLpm(LEAK_HOLE_M, head)
          const lost = Math.min(state.litres, lpm * minutes)
          state.litres -= lost
          this.#puddle(item.id, ...frontOf(item), lost)
        }
      } else if (item.kind === 'pot') {
        if (rainMm > 0) this.#pour(item.id, rainMm * potAreaM2(item), 0, 0)
        const dry = DRYING_PCT_PER_MIN[item.drying ?? 'off'] * minutes
        state.soilMoisturePct = Math.max(0, state.soilMoisturePct - dry)
      }
    }
  }

  /** A button of a running tank, pot or tap. False when it does not fit the item. */
  act(id: string, action: WaterAction): boolean {
    const item = this.#items.get(id)
    const state = this.#state.get(id)
    if (!item || !state) return false
    switch (action.kind) {
      case 'add':
        if (item.kind === 'tap' || !(action.litres > 0)) return false
        this.#pour(id, action.litres, 0, 0)
        return true
      case 'empty':
        if (item.kind !== 'tank') return false
        state.litres = 0
        state.ntu = 0
        state.saltPpt = 0
        return true
      case 'dirt':
        if (item.kind !== 'tank' || state.litres <= 0) return false
        state.ntu = clamp(state.ntu + action.ntu, 0, 3000)
        return true
      case 'salt':
        if (item.kind !== 'tank' || state.litres <= 0) return false
        state.saltPpt = clamp(state.saltPpt + action.ppt, 0, 40)
        return true
      case 'leak':
        if (item.kind !== 'tank') return false
        state.leak = action.leak
        return true
      case 'tap':
        if (item.kind !== 'tap') return false
        state.open = action.open
        return true
    }
  }

  /** Soil moisture (0..1) of the pot at a position, or null outside pots. */
  soilMoistureAt(position: SimVec3): number | null {
    const item = waterContainerAt([...this.#items.values()], position)
    return item?.kind === 'pot' ? this.#state.get(item.id)!.soilMoisturePct / 100 : null
  }

  /** What a part at `position` has around it. */
  sample(partInstanceId: string, position: SimVec3): WaterSample {
    const item = waterContainerAt([...this.#items.values()], position)
    const flowLpm = this.#partLpm.get(partInstanceId) ?? 0
    const covered = item?.kind === 'tank' && item.lid === true
    const rain = covered ? 0 : { off: 0, light: 0.4, medium: 0.7, heavy: 1 }[this.rain]
    if (item?.kind === 'tank') {
      const state = this.#state.get(item.id)!
      return {
        depthM: Math.max(0, this.#surfaceY(item) - position[1]),
        ntu: state.ntu,
        saltPpt: state.saltPpt,
        rain,
        flowLpm,
      }
    }
    return {
      depthM: position[1] < 0.01 && this.#inPuddle(position) ? PUDDLE_DEPTH_M : 0,
      ntu: 0,
      saltPpt: 0,
      rain,
      flowLpm,
    }
  }

  #inPuddle(position: SimVec3): boolean {
    for (const p of this.#puddles.values()) {
      if (Math.hypot(position[0] - p.x, position[2] - p.z) <= puddleRadiusM(p.litres)) return true
    }
    return false
  }

  /**
   * Nearest tank or pot along a ray: the water (or the empty bottom) when it goes in through the
   * open top, the wall when it comes from the side.
   */
  raycast(origin: SimVec3, dir: SimVec3, maxRangeM: number): WorldObstacleHit | null {
    let best: WorldObstacleHit | null = null
    for (const item of this.#items.values()) {
      if (item.kind === 'tap') continue
      const d = this.#rayItem(item, origin, dir)
      if (d === null || d <= 1e-9 || d > maxRangeM || (best && best.distanceM <= d)) continue
      best = {
        distanceM: d,
        point: [origin[0] + dir[0] * d, origin[1] + dir[1] * d, origin[2] + dir[2] * d],
        targetId: item.id,
        targetKind: item.kind === 'tank' ? 'water' : 'pot',
      }
    }
    return best
  }

  #rayItem(item: Exclude<WaterItem, { kind: 'tap' }>, o: SimVec3, d: SimVec3): number | null {
    const bottom = item.position[1]
    const top = bottom + item.heightM
    const inside = o[1] >= bottom && o[1] <= top && overWaterItem(item, o[0], o[2])
    if (d[1] < -1e-9 && (inside || o[1] > top)) {
      const through = inside ? null : (top - o[1]) / d[1]
      const entersTop =
        inside || overWaterItem(item, o[0] + d[0] * through!, o[2] + d[2] * through!)
      if (entersTop) {
        const surface = item.kind === 'tank' ? this.#surfaceY(item) : bottom + item.heightM * 0.9
        const t = (Math.min(surface, Math.max(o[1], bottom)) - o[1]) / d[1]
        if (overWaterItem(item, o[0] + d[0] * t, o[2] + d[2] * t)) return t
        // A slanted ray reaches the wall first.
        return this.#rayWalls(item, o, d, bottom, top)
      }
    }
    return this.#rayWalls(item, o, d, bottom, top)
  }

  #rayWalls(
    item: Exclude<WaterItem, { kind: 'tap' }>,
    o: SimVec3,
    d: SimVec3,
    bottom: number,
    top: number,
  ): number | null {
    const hits: number[] = []
    const ox = o[0] - item.position[0]
    const oz = o[2] - item.position[2]
    if (item.kind === 'pot' || item.shape === 'round') {
      const r = item.widthM / 2
      const a = d[0] * d[0] + d[2] * d[2]
      if (a < 1e-12) return null
      const b = 2 * (ox * d[0] + oz * d[2])
      const disc = b * b - 4 * a * (ox * ox + oz * oz - r * r)
      if (disc < 0) return null
      hits.push((-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a))
    } else {
      const hx = item.widthM / 2
      const hz = item.depthM / 2
      for (const side of [-1, 1]) {
        if (Math.abs(d[0]) > 1e-12) {
          const t = (side * hx - ox) / d[0]
          if (Math.abs(oz + d[2] * t) <= hz) hits.push(t)
        }
        if (Math.abs(d[2]) > 1e-12) {
          const t = (side * hz - oz) / d[2]
          if (Math.abs(ox + d[0] * t) <= hx) hits.push(t)
        }
      }
    }
    let best: number | null = null
    for (const t of hits) {
      const y = o[1] + d[1] * t
      if (t > 1e-9 && y >= bottom && y <= top && (best === null || t < best)) best = t
    }
    return best
  }

  /** Rounded so an idle tank does not count as a change on every frame. */
  state(): WaterState {
    const items: Record<string, WaterItemState> = {}
    for (const [id, s] of this.#state) {
      items[id] = {
        litres: round(s.litres, 4),
        ntu: round(s.ntu, 1),
        saltPpt: round(s.saltPpt, 2),
        soilMoisturePct: round(s.soilMoisturePct, 2),
        leak: s.leak,
        open: s.open,
      }
    }
    return {
      rain: this.rain,
      items,
      hoses: Object.fromEntries([...this.#hoseLpm].map(([id, v]) => [id, round(v, 3)])),
      puddles: [...this.#puddles].map(([id, p]) => ({
        id,
        x: p.x,
        z: p.z,
        litres: round(p.litres, 3),
        radiusM: round(puddleRadiusM(p.litres), 3),
      })),
    }
  }

  /** The display copy of the world follows the running simulation. */
  applyState(state: WaterState): void {
    for (const [id, s] of Object.entries(state.items)) {
      if (this.#items.has(id)) this.#state.set(id, { ...s })
    }
    this.#hoseLpm = new Map(Object.entries(state.hoses))
    this.#puddles = new Map(state.puddles.map((p) => [p.id, { x: p.x, z: p.z, litres: p.litres }]))
    this.#partLpm.clear()
    for (const path of this.#paths) {
      const lpm = this.#hoseLpm.get(path.hoseIds[0]!) ?? 0
      for (const part of path.inline) this.#partLpm.set(part.id, lpm)
    }
  }
}

export function puddleRadiusM(litres: number): number {
  return Math.sqrt(Math.max(0, litres) / 1000 / PUDDLE_DEPTH_M / Math.PI)
}
