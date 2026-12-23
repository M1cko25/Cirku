import type { SimVec3 } from '@cirku/parts/sdk'
import {
  burningWidthM,
  CANDLE_HEIGHT_M,
  DEFAULT_FIRE_DELAY_S,
  DEFAULT_FIRE_ROOM_M,
  firePowerKw,
  fireWidthM,
  flameHeightM,
  HEAT_FADE_S,
  IGNITION_KJ_PER_M2,
  MAX_BURNING,
  RADIATED_SHARE,
  type Burn,
  type FireBox,
  type FireItem,
  type FireKind,
  type FireSettings,
} from '@cirku/project-format'

/**
 * Calculated fire and smoke (Fire and Smoke Simulation v1, ADR-106). Every fire is one heat output,
 * the smoke is one level under the ceiling and one at table height, and what a sensor gets follows
 * from its distance. No particles, no randomness: the same project and the same user actions give
 * the same readings on every PC. The numbers are believable, not fire engineering.
 */

/** Simulated time of one fire step. */
export const FIRE_STEP_NS = 50_000_000n

/** Candela per kW: 80 W of candle is 1 cd. */
const CANDELA_PER_KW = 12.5
/** Furniture and walls take up heat too. */
const ROOM_HEAT_KJ_PER_M3K = 6
const MAX_AIR_RISE_C = 900
const MAX_SMOKE_PPM = 20_000
/** Seconds until about two thirds of the smoke is gone. */
const CLEARING_S = { slow: 1200, normal: 300, fast: 60 } as const
/** Seconds in which the two layers even out; thick smoke comes down faster. */
const MIXING_S = 90
/** A wet thing is dry again in this time, and a fire recovers when the water stops. */
const DRYING_S = 60
/** One press of "More smoke". */
const EXTRA_SMOKE = 0.25
/** Something that catches fire burns fully after this time. */
const CATCH_S = 5
/** Smoke setting of a burning box or model. */
const BOX_SMOKE = 0.2

export type FireAction =
  { readonly kind: 'light' } | { readonly kind: 'put_out' } | { readonly kind: 'more_smoke' }

/** Water that lands on the floor or falls from the sky, for putting fires out. */
export interface FireWater {
  readonly jets: readonly { readonly x: number; readonly z: number; readonly lpm: number }[]
  /** Rain, millimetres per simulated second. */
  readonly rainMmPerS: number
}

export const NO_FIRE_WATER: FireWater = { jets: [], rainMmPerS: 0 }

export interface FireItemState {
  burning: boolean
  /** 0 = out, 1 = full size. */
  level: number
  /** Smoke setting plus what "More smoke" added. */
  smoke: number
  /** Burnable things: 0 cold, 1 catches fire. */
  heat: number
  /** Burnt out: black, and it does not burn again in this run. */
  burnt: boolean
}

/** Plain data for the 3D view, the World panel and the display copy of the world. */
export interface FireState {
  readonly items: Readonly<Record<string, Readonly<FireItemState>>>
  /** Smoke under the ceiling and at table height, ppm above clean air. */
  readonly ceilingPpm: number
  readonly tablePpm: number
  /** How much warmer the fire made the air under the ceiling, degrees C. */
  readonly roomRiseC: number
}

/** What the fires add at one place. */
export interface FireEffect {
  readonly temperatureC: number
  readonly lightLux: number
  readonly gasPpm: number
}

export const NO_FIRE_EFFECT: FireEffect = { temperatureC: 0, lightLux: 0, gasPpm: 0 }

/** A fire, a smoke source or something that can burn, with what never changes during a step. */
interface Thing {
  readonly id: string
  readonly kind: FireKind
  readonly item: FireItem | null
  readonly box: FireBox | null
  readonly burn: Burn | null
  readonly x: number
  /** Where the flames start. */
  readonly y: number
  readonly z: number
  readonly widthM: number
  readonly kw: number
  readonly smoke: number
}

interface ThingState {
  burning: boolean
  /** Still waits for its start. */
  waiting: boolean
  ageS: number
  extraSmoke: number
  wetL: number
  heat: number
  burnt: boolean
  level: number
}

interface Source extends Thing {
  /** Heat now, kW. */
  readonly nowKw: number
  /** Smoke output now, ppm x m3 per second. */
  readonly smokeRate: number
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function round(v: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(v * f) / f
}

/** Litres that put out a fire of `kw` when they land on it at once. */
export function waterToPutOutL(kw: number): number {
  return kw < 0.2 ? 0.002 : 0.05 + 0.05 * kw
}

function thingOfItem(item: FireItem): Thing {
  const widthM = fireWidthM(item)
  const [x, y, z] = item.position
  return {
    id: item.id,
    kind: item.kind,
    item,
    box: null,
    burn: null,
    x,
    y: y + (item.kind === 'candle' ? CANDLE_HEIGHT_M : 0.02),
    z,
    widthM,
    kw: firePowerKw(item.kind, widthM),
    smoke: item.smoke ?? 0,
  }
}

function thingOfBox(box: FireBox): Thing {
  const widthM = burningWidthM(box.max[0] - box.min[0], box.max[2] - box.min[2])
  return {
    id: box.id,
    kind: 'box',
    item: null,
    box,
    burn: box.burn,
    x: (box.min[0] + box.max[0]) / 2,
    y: (box.min[1] + box.max[1]) / 2,
    z: (box.min[2] + box.max[2]) / 2,
    widthM,
    kw: firePowerKw('box', widthM),
    smoke: BOX_SMOKE,
  }
}

export class FireSimulation {
  #settings: FireSettings
  #boxes: readonly FireBox[]
  #things: readonly Thing[] = []
  #states = new Map<string, ThingState>()
  #timeS = 0
  #ceilingPpm = 0
  #tablePpm = 0
  #riseC = 0
  #sources: readonly Source[] = []
  /** The same places are asked for again and again between two steps. */
  #effects = new WeakMap<SimVec3, { version: number; key: string; effect: FireEffect }>()
  #version = 0

  constructor(settings?: FireSettings, boxes: readonly FireBox[] = []) {
    this.#settings = settings ?? {}
    this.#boxes = boxes
    this.#rebuild()
  }

  get isEmpty(): boolean {
    return this.#things.length === 0 && this.#boxes.length === 0
  }

  /** Boxes and burnable models: they stand in the way of light and sound. */
  get boxes(): readonly FireBox[] {
    return this.#boxes
  }

  get #room(): readonly [number, number, number] {
    return this.#settings.roomM ?? DEFAULT_FIRE_ROOM_M
  }

  /** Live edits from the World panel: what burns keeps burning, new things start from now. */
  update(settings: FireSettings | undefined, boxes: readonly FireBox[] = this.#boxes): void {
    this.#settings = settings ?? {}
    this.#boxes = boxes
    this.#rebuild()
  }

  #rebuild(): void {
    this.#things = [
      ...(this.#settings.items ?? []).filter((i) => i.kind !== 'box').map(thingOfItem),
      ...this.#boxes.filter((b) => b.burn).map(thingOfBox),
    ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const ids = new Set(this.#things.map((t) => t.id))
    for (const id of [...this.#states.keys()]) if (!ids.has(id)) this.#states.delete(id)
    for (const { id, item } of this.#things) {
      if (this.#states.has(id)) continue
      const start = item ? (item.start ?? 'run') : 'hand'
      this.#states.set(id, {
        burning: start === 'run' && this.#burningCount() < MAX_BURNING,
        waiting: start === 'delay',
        ageS: 0,
        extraSmoke: 0,
        wetL: 0,
        heat: 0,
        burnt: false,
        level: 0,
      })
    }
    for (const thing of this.#things) this.#updateLevel(thing)
    this.#refresh()
  }

  #burningCount(): number {
    let n = 0
    for (const s of this.#states.values()) if (s.burning) n++
    return n
  }

  #updateLevel(thing: Thing): void {
    const s = this.#states.get(thing.id)!
    if (!s.burning) {
      s.level = 0
      return
    }
    let grown = 1
    if (thing.burn) {
      const left = thing.burn.burnSec - s.ageS
      grown = clamp(0.2 + (0.8 * s.ageS) / CATCH_S, 0.2, 1)
      // It dies down in the last sixth of its burn time.
      grown = Math.min(grown, clamp(left / (thing.burn.burnSec / 6), 0.1, 1))
    } else if (thing.item?.kind === 'fire' && (thing.item.growSec ?? 0) > 0) {
      grown = clamp(0.1 + (0.9 * s.ageS) / thing.item.growSec!, 0.1, 1)
    }
    s.level = grown * clamp(1 - s.wetL / waterToPutOutL(thing.kw), 0, 1)
  }

  #refresh(): void {
    const sources: Source[] = []
    for (const thing of this.#things) {
      const s = this.#states.get(thing.id)!
      if (s.level <= 0) continue
      const amount = clamp(thing.smoke + s.extraSmoke, 0, 1)
      const scale = thing.kind === 'fire' || thing.kind === 'box' ? thing.widthM / 0.2 : 1
      const full = (thing.kind === 'candle' ? 3 : 50 * scale) + 2000 * amount * scale
      sources.push({ ...thing, nowKw: thing.kw * s.level, smokeRate: full * s.level })
    }
    this.#sources = sources
    this.#version++
  }

  /** Advance the fires by `dtS` simulated seconds. */
  step(dtS: number, water: FireWater = NO_FIRE_WATER): void {
    if (dtS <= 0 || this.#things.length === 0) return
    this.#timeS += dtS
    let burning = this.#burningCount()
    const lightUp = (s: ThingState) => {
      if (burning >= MAX_BURNING) return
      burning++
      s.waiting = false
      s.burning = true
      s.ageS = 0
    }
    for (const thing of this.#things) {
      const s = this.#states.get(thing.id)!
      const wetted = this.#wet(thing, s, dtS, water)
      if (s.waiting && this.#timeS >= (thing.item?.delaySec ?? DEFAULT_FIRE_DELAY_S) - 1e-9) {
        lightUp(s)
      }
      if (thing.burn && !s.burning && !s.burnt) {
        this.#heat(thing, s, dtS)
        if (s.heat >= 1) lightUp(s)
      }
      if (s.burning) s.ageS += dtS
      if (thing.burn && s.burning && s.ageS >= thing.burn.burnSec) {
        s.burning = false
        s.burnt = true
        burning--
      }
      this.#updateLevel(thing)
      if (s.burning && wetted && s.level <= 0) {
        s.burning = false
        s.heat = 0
        burning--
      }
    }
    this.#smokeAndHeat(dtS)
    this.#refresh()
  }

  /** Radiant heat of the fires around it, until it is hot enough to burn. */
  #heat(thing: Thing, s: ThingState, dtS: number): void {
    const { min, max } = thing.box!
    let kwPerM2 = 0
    for (const f of this.#sources) {
      if (f.kind === 'smoke' || f.id === thing.id) continue
      const y = f.y + flameHeightM(f.kind, f.nowKw, f.widthM) / 2
      // From the flame to the nearest side of the thing.
      const d = Math.hypot(
        f.x - clamp(f.x, min[0], max[0]),
        y - clamp(y, min[1], max[1]),
        f.z - clamp(f.z, min[2], max[2]),
      )
      kwPerM2 += (RADIATED_SHARE * f.nowKw) / (4 * Math.PI * Math.max(0.03, d) ** 2)
    }
    const dry = 1 - s.wetL / waterToPutOutL(thing.kw)
    const gain = (kwPerM2 / IGNITION_KJ_PER_M2[thing.burn!.material]) * dry
    s.heat = clamp(s.heat + (gain - s.heat / HEAT_FADE_S) * dtS, 0, 1)
  }

  /** Water on a fire or a thing; true while some lands on it. */
  #wet(thing: Thing, s: ThingState, dtS: number, water: FireWater): boolean {
    const halfX = thing.box ? (thing.box.max[0] - thing.box.min[0]) / 2 : thing.widthM / 2
    const halfZ = thing.box ? (thing.box.max[2] - thing.box.min[2]) / 2 : thing.widthM / 2
    let litres = 0
    for (const jet of water.jets) {
      if (
        Math.abs(jet.x - thing.x) <= Math.max(0.05, halfX + 0.03) &&
        Math.abs(jet.z - thing.z) <= Math.max(0.05, halfZ + 0.03)
      ) {
        litres += (jet.lpm / 60) * dtS
      }
    }
    // One millimetre of rain is a litre per square metre.
    litres += water.rainMmPerS * dtS * Math.PI * (thing.widthM / 2) ** 2
    const need = waterToPutOutL(thing.kw)
    s.wetL = clamp(s.wetL + litres - (need * dtS) / DRYING_S, 0, need)
    return litres > 0
  }

  #smokeAndHeat(dtS: number): void {
    const [w, d, h] = this.#room
    const volume = w * d * h
    let smoke = 0
    let kw = 0
    for (const s of this.#sources) {
      smoke += s.smokeRate
      kw += s.nowKw
    }
    const keep = Math.exp(-dtS / CLEARING_S[this.#settings.clearing ?? 'normal'])
    const mix = (dtS / MIXING_S) * (1 + this.#ceilingPpm / 5000)
    const down = (this.#ceilingPpm - this.#tablePpm) * Math.min(0.5, mix)
    const added = (smoke * dtS) / (volume / 2)
    this.#ceilingPpm = clamp((this.#ceilingPpm + added - down) * keep, 0, MAX_SMOKE_PPM)
    this.#tablePpm = clamp((this.#tablePpm + down) * keep, 0, MAX_SMOKE_PPM)
    const warmed = ((1 - RADIATED_SHARE) * kw * dtS) / (ROOM_HEAT_KJ_PER_M3K * volume)
    this.#riseC = Math.min(400, this.#riseC + warmed) * keep
  }

  /** A button of a running fire or burnable thing. False when it cannot do that now. */
  act(id: string, action: FireAction): boolean {
    const thing = this.#things.find((t) => t.id === id)
    if (!thing) return false
    const s = this.#states.get(id)!
    switch (action.kind) {
      case 'more_smoke':
        if (!s.burning || thing.kind === 'candle') return false
        s.extraSmoke = Math.min(1, s.extraSmoke + EXTRA_SMOKE)
        break
      case 'light':
        if (s.burnt || (!s.burning && this.#burningCount() >= MAX_BURNING)) return false
        s.burning = true
        s.waiting = false
        s.ageS = 0
        s.wetL = 0
        s.heat = thing.burn ? 1 : 0
        break
      case 'put_out':
        s.burning = false
        s.waiting = false
        s.heat = 0
        // Next to another fire it would catch fire again at once.
        s.wetL = thing.burn ? waterToPutOutL(thing.kw) : 0
        break
    }
    this.#updateLevel(thing)
    this.#refresh()
    return true
  }

  /** What the fires add at `position`. */
  effectAt(position: SimVec3): FireEffect {
    if (this.#things.length === 0) return NO_FIRE_EFFECT
    const key = `${position[0]},${position[1]},${position[2]}`
    const cached = this.#effects.get(position)
    // The key guards against a caller that reuses one array for several places.
    if (cached?.version === this.#version && cached.key === key) return cached.effect
    const effect = this.#computeEffect(position)
    this.#effects.set(position, { version: this.#version, key, effect })
    return effect
  }

  #computeEffect([px, py, pz]: SimVec3): FireEffect {
    const [w, d, h] = this.#room
    const inRoom = Math.abs(px) <= w / 2 && Math.abs(pz) <= d / 2 && py <= h
    let temperatureC = 0
    let lightLux = 0
    let gasPpm = 0
    if (inRoom) {
      // Clean air below, smoke above, and a soft edge between 40 and 70 % of the height.
      const t = clamp((py / h - 0.4) / 0.3, 0, 1)
      gasPpm = this.#tablePpm + (this.#ceilingPpm - this.#tablePpm) * t
      temperatureC = this.#riseC * (0.4 + 0.6 * t)
    }
    for (const s of this.#sources) {
      const side = Math.hypot(px - s.x, pz - s.z)
      const up = py - s.y
      const r2 = Math.max(0.0004, side * side + up * up)
      if (s.kind !== 'smoke') {
        lightLux += (CANDELA_PER_KW * s.nowKw) / r2
        // Radiant heat on a small sensor that the air cools again.
        const wPerM2 = (RADIATED_SHARE * s.nowKw * 1000) / (4 * Math.PI * r2)
        temperatureC += Math.min(MAX_AIR_RISE_C, wPerM2 / 30)
      }
      // Smoke drifting off sideways.
      const near = s.smokeRate / (4 * Math.PI * 0.1 * Math.max(0.05, Math.sqrt(r2)))
      let plume = 0
      if (up > 0) {
        const z = Math.max(0.05, up)
        const spread = s.widthM / 2 + 0.12 * z
        const share = Math.exp(-(side * side) / (spread * spread))
        if (share > 1e-4) {
          const q = s.nowKw * (1 - RADIATED_SHARE)
          const z53 = Math.pow(z, 5 / 3)
          temperatureC += share * Math.min(MAX_AIR_RISE_C, (25 * Math.pow(q, 2 / 3)) / z53)
          // Air carried up with the smoke, cubic metres per second.
          const air = Math.max(0.002, (0.071 * Math.cbrt(q) * z53) / 1.2)
          plume = share * (s.smokeRate / air)
        }
      }
      gasPpm += Math.max(near, plume)
    }
    return {
      temperatureC: Math.min(MAX_AIR_RISE_C, temperatureC),
      lightLux,
      gasPpm: Math.min(MAX_SMOKE_PPM, gasPpm),
    }
  }

  /** Middle of each flame with its heat, for flame sensors. */
  flames(): { id: string; point: SimVec3; radiusM: number; kw: number }[] {
    return this.#sources
      .filter((s) => s.kind !== 'smoke')
      .map((s) => {
        const height = flameHeightM(s.kind, s.nowKw, s.widthM)
        return {
          id: s.id,
          point: [s.x, s.y + height / 2, s.z] as const,
          radiusM: Math.max(height, s.widthM) / 2,
          kw: s.nowKw,
        }
      })
  }

  /** Rounded so a steady fire does not count as a change on every frame. */
  state(): FireState {
    const items: Record<string, FireItemState> = {}
    for (const thing of this.#things) {
      const s = this.#states.get(thing.id)!
      items[thing.id] = {
        burning: s.burning,
        level: round(s.level, 2),
        smoke: round(clamp(thing.smoke + s.extraSmoke, 0, 1), 2),
        heat: round(s.heat, 2),
        burnt: s.burnt,
      }
    }
    return {
      items,
      ceilingPpm: Math.round(this.#ceilingPpm),
      tablePpm: Math.round(this.#tablePpm),
      roomRiseC: round(this.#riseC, 1),
    }
  }

  /** The display copy of the world follows the running simulation. */
  applyState(state: FireState): void {
    this.#ceilingPpm = state.ceilingPpm
    this.#tablePpm = state.tablePpm
    this.#riseC = state.roomRiseC
    for (const thing of this.#things) {
      const from = state.items[thing.id]
      if (!from) continue
      const s = this.#states.get(thing.id)!
      s.burning = from.burning
      s.level = from.level
      s.extraSmoke = Math.max(0, from.smoke - thing.smoke)
      s.heat = from.heat
      s.burnt = from.burnt
    }
    this.#refresh()
  }
}
