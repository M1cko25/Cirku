import type {
  EnvironmentSample,
  SimVec3,
  WaterSample,
  WorldContext,
  WorldMotionSample,
  WorldObstacleHit,
} from '@cirku/parts/sdk'
import { NO_WATER } from '@cirku/parts/sdk'
import { DayNightCycle } from './dayNight'
import { EnvironmentModel, luxToNormalized } from './environment'
import { FireSimulation, type FireWater } from './fire'
import { WaterSimulation } from './water'
import { intersectRayAabb, WalkingPersonAgent, type WalkingPersonState } from './walkingPerson'

/** Static axis-aligned obstacle box (e.g. room wall, door, furniture) for raycasts & PIR occlusion. */
export interface WorldObstacleBox {
  readonly id: string
  readonly kind?: string
  readonly min: SimVec3
  readonly max: SimVec3
  readonly enabled?: boolean
}

export interface WorldSimulationOptions {
  readonly environment?: EnvironmentModel
  readonly dayNight?: DayNightCycle | null
  readonly people?: readonly WalkingPersonAgent[]
  readonly obstacles?: readonly WorldObstacleBox[]
  readonly water?: WaterSimulation
  readonly fire?: FireSimulation
}

function normalizeVec3(v: SimVec3): SimVec3 {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len < 1e-12) return [0, 0, 1]
  return [v[0] / len, v[1] / len, v[2] / len]
}

function clampCos(v: number): number {
  return Math.min(1, Math.max(-1, v))
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Deterministic world engine uniting `EnvironmentModel`, `DayNightCycle`,
 * `WalkingPersonAgent`s, and static obstacles behind the Part SDK v1 `WorldContext` interface.
 *
 * UI-free, seeded, zero DOM/Three/Date.now/Math.random.
 */
export class WorldSimulation implements WorldContext {
  readonly environment: EnvironmentModel
  /** Tanks, pots, taps, hoses and rain (Water Simulation v1). */
  readonly water: WaterSimulation
  /** Fires, smoke and things that can burn (Fire and Smoke Simulation v1). */
  readonly fire: FireSimulation
  #dayNight: DayNightCycle | null
  readonly #people = new Map<string, WalkingPersonAgent>()
  readonly #obstacles = new Map<string, WorldObstacleBox>()

  constructor(options: WorldSimulationOptions = {}) {
    this.environment = options.environment ?? new EnvironmentModel()
    this.water = options.water ?? new WaterSimulation(undefined)
    this.fire = options.fire ?? new FireSimulation()
    this.#dayNight = options.dayNight ?? null
    if (this.#dayNight) {
      this.environment.setAmbientProvider(this.#dayNight.asAmbientProvider())
    }
    if (options.people) {
      for (const p of options.people) {
        this.addPerson(p)
      }
    }
    if (options.obstacles) {
      for (const obs of options.obstacles) {
        this.addObstacle(obs)
      }
    }
  }

  get dayNight(): DayNightCycle | null {
    return this.#dayNight
  }

  setDayNight(cycle: DayNightCycle | null): void {
    this.#dayNight = cycle
    this.environment.setAmbientProvider(cycle ? cycle.asAmbientProvider() : null)
  }

  addPerson(person: WalkingPersonAgent): void {
    if (this.#people.has(person.id)) {
      throw new Error(`WalkingPersonAgent "${person.id}" already exists in WorldSimulation.`)
    }
    this.#people.set(person.id, person)
  }

  removePerson(id: string): boolean {
    return this.#people.delete(id)
  }

  getPerson(id: string): WalkingPersonAgent | undefined {
    return this.#people.get(id)
  }

  listPeople(): readonly WalkingPersonAgent[] {
    return [...this.#people.values()].sort((a, b) => compareAscii(a.id, b.id))
  }

  /** Evaluate all walking-person agents deterministically at virtual timestamp `timeNs`. */
  evaluatePeople(timeNs: bigint): WalkingPersonState[] {
    return this.listPeople().map((p) => p.evaluate(timeNs))
  }

  addObstacle(obstacle: WorldObstacleBox): void {
    if (this.#obstacles.has(obstacle.id)) {
      throw new Error(`Obstacle "${obstacle.id}" already exists in WorldSimulation.`)
    }
    this.#obstacles.set(obstacle.id, obstacle)
  }

  removeObstacle(id: string): boolean {
    return this.#obstacles.delete(id)
  }

  listObstacles(): readonly WorldObstacleBox[] {
    return [...this.#obstacles.values()].sort((a, b) => compareAscii(a.id, b.id))
  }

  /** Sample spatial environment fields (with active zones & day/night cycle) at `(position, timeNs)`. */
  sampleEnvironment(position: SimVec3, timeNs: bigint = 0n): EnvironmentSample {
    const sample = this.#withFire(this.environment.sample(position, timeNs), position)
    if (this.water.isEmpty) return sample
    const soil = this.water.soilMoistureAt(position)
    return soil === null ? sample : { ...sample, soilMoisture: soil, soilMoisturePct: soil * 100 }
  }

  #withFire(sample: EnvironmentSample, position: SimVec3): EnvironmentSample {
    if (this.fire.isEmpty) return sample
    const add = this.fire.effectAt(position)
    const lightLux = sample.lightLux + add.lightLux
    return {
      ...sample,
      temperatureC: sample.temperatureC + add.temperatureC,
      lightLux,
      lightNormalized: luxToNormalized(lightLux, this.environment.lightReferenceLux),
      gasPpm: sample.gasPpm + add.gasPpm,
    }
  }

  /** Advance the fires; hoses that pour on them and rain put them out. */
  stepFire(dtS: number): void {
    const water: FireWater = this.water.isEmpty
      ? { jets: [], rainMmPerS: 0 }
      : { jets: this.water.floorJets(), rainMmPerS: this.water.rainMmPerS }
    this.fire.step(dtS, water)
  }

  /** Infrared of the flames a sensor sees; walls, people and boxes block it, glass tanks do not. */
  senseFlame(origin: SimVec3, direction: SimVec3, fovDeg: number, timeNs: bigint = 0n): number {
    if (this.fire.isEmpty) return 0
    const dir = normalizeVec3(direction)
    const half = (fovDeg * Math.PI) / 360
    let sum = 0
    for (const flame of this.fire.flames()) {
      const to: SimVec3 = [
        flame.point[0] - origin[0],
        flame.point[1] - origin[1],
        flame.point[2] - origin[2],
      ]
      const dist = Math.hypot(...to)
      const ray = normalizeVec3(to)
      const cos = ray[0] * dir[0] + ray[1] * dir[1] + ray[2] * dir[2]
      const wide = Math.asin(Math.min(1, flame.radiusM / Math.max(dist, 1e-6)))
      const angle = Math.max(0, Math.acos(clampCos(cos)) - wide)
      if (angle > half || this.#isBlocked(origin, ray, dist - flame.radiusM, flame.id, timeNs)) {
        continue
      }
      // Half as sensitive at the edge of its view.
      const aim = 1 - 0.5 * (angle / half)
      sum += (aim * flame.kw) / Math.max(0.0025, dist * dist)
    }
    return sum
  }

  #isBlocked(
    origin: SimVec3,
    dir: SimVec3,
    rangeM: number,
    ignoreId: string,
    timeNs: bigint,
  ): boolean {
    if (rangeM <= 0) return false
    for (const obs of this.#obstacles.values()) {
      // A burning model must not hide its own flames.
      if (obs.enabled === false || obs.id.startsWith(`model:${ignoreId}:`)) continue
      const hit = intersectRayAabb(origin, dir, obs.min, obs.max, rangeM)
      if (hit !== null && hit > 0) return true
    }
    for (const box of this.fire.boxes) {
      if (!box.solid || box.id === ignoreId) continue
      const hit = intersectRayAabb(origin, dir, box.min, box.max, rangeM)
      if (hit !== null && hit > 0) return true
    }
    return this.listPeople().some(
      (p) => p.enabled && p.intersectRay(p.evaluate(timeNs), origin, dir, rangeM) !== null,
    )
  }

  sampleWater(partInstanceId: string, position: SimVec3): WaterSample {
    return this.water.isEmpty ? NO_WATER : this.water.sample(partInstanceId, position)
  }

  /**
   * Cast a ray from `origin` along `direction` up to `maxRangeM` against all enabled walking people
   * and static obstacles. Returns the nearest `WorldObstacleHit`, or `null` if clear.
   */
  raycast(
    origin: SimVec3,
    direction: SimVec3,
    maxRangeM: number,
    timeNs: bigint = 0n,
  ): WorldObstacleHit | null {
    if (!Number.isFinite(maxRangeM) || maxRangeM <= 0) return null
    const dir = normalizeVec3(direction)

    let best: WorldObstacleHit | null = null

    const recordHit = (distanceM: number, targetId: string, targetKind: string) => {
      if (
        best === null ||
        distanceM < best.distanceM - 1e-12 ||
        (Math.abs(distanceM - best.distanceM) <= 1e-12 && compareAscii(targetId, best.targetId) < 0)
      ) {
        best = {
          distanceM,
          point: [
            origin[0] + dir[0] * distanceM,
            origin[1] + dir[1] * distanceM,
            origin[2] + dir[2] * distanceM,
          ],
          targetId,
          targetKind,
        }
      }
    }

    for (const person of this.listPeople()) {
      if (!person.enabled) continue
      const state = person.evaluate(timeNs)
      const hitDist = person.intersectRay(state, origin, dir, maxRangeM)
      if (hitDist !== null) {
        recordHit(hitDist, person.id, person.kind)
      }
    }

    for (const obs of this.listObstacles()) {
      if (obs.enabled === false) continue
      const hitDist = intersectRayAabb(origin, dir, obs.min, obs.max, maxRangeM)
      // 0 = the sensor is inside the box (a room model without wall boxes): that is not in front.
      if (hitDist !== null && hitDist > 0) {
        recordHit(hitDist, obs.id, obs.kind ?? 'obstacle')
      }
    }

    if (!this.water.isEmpty) {
      const hit = this.water.raycast(origin, dir, maxRangeM)
      if (hit) recordHit(hit.distanceM, hit.targetId, hit.targetKind)
    }
    for (const box of this.fire.boxes) {
      if (!box.solid) continue
      const hitDist = intersectRayAabb(origin, dir, box.min, box.max, maxRangeM)
      if (hitDist !== null && hitDist > 0) recordHit(hitDist, box.id, 'box')
    }

    return best
  }

  /**
   * Sense warm-body motion (PIR) within a directional cone (`origin`, `direction`, full `fovDeg`,
   * `rangeM`). Checks that the object is enabled, warm, moving, inside the cone/range, and not occluded
   * by a static obstacle box between the sensor and the person's torso.
   */
  senseMotion(
    origin: SimVec3,
    direction: SimVec3,
    fovDeg: number,
    rangeM: number,
    timeNs: bigint = 0n,
  ): WorldMotionSample {
    if (!Number.isFinite(rangeM) || rangeM <= 0 || !Number.isFinite(fovDeg) || fovDeg <= 0) {
      return { detected: false, nearestDistanceM: null, targetSpeedMps: 0 }
    }

    const dir = normalizeVec3(direction)
    const halfAngleRad = (Math.min(360, fovDeg) * Math.PI) / 360
    const minCos = Math.cos(halfAngleRad)

    let nearestDist: number | null = null
    let nearestSpeed = 0

    for (const person of this.listPeople()) {
      if (!person.enabled || !person.warm) continue
      const state = person.evaluate(timeNs)
      if (!state.isMoving) continue

      for (const { point: target, radiusM } of person.warmPoints(state)) {
        const toX = target[0] - origin[0]
        const toY = target[1] - origin[1]
        const toZ = target[2] - origin[2]
        const dist = Math.hypot(toX, toY, toZ)
        if (dist > rangeM + radiusM) continue

        let inCone = false
        let rayDir: SimVec3 = dir
        if (dist < 1e-6) {
          inCone = true
        } else {
          rayDir = [toX / dist, toY / dist, toZ / dist]
          const cosAngle = rayDir[0] * dir[0] + rayDir[1] * dir[1] + rayDir[2] * dir[2]
          // Account for angular width of the person's cylinder radius at distance `dist`
          const angularPadding = Math.asin(Math.min(1, radiusM / dist))
          const angle = Math.acos(Math.min(1, Math.max(-1, cosAngle)))
          inCone = angle - angularPadding <= halfAngleRad + 1e-6 || cosAngle >= minCos
        }
        if (!inCone) continue

        // Check occlusion against static obstacles between sensor and person
        let occluded = false
        const surfaceDist = Math.max(0, dist - radiusM)
        if (surfaceDist > 1e-4) {
          for (const obs of this.listObstacles()) {
            if (obs.enabled === false) continue
            const hit = intersectRayAabb(origin, rayDir, obs.min, obs.max, surfaceDist)
            if (hit !== null && hit < surfaceDist - 1e-4) {
              occluded = true
              break
            }
          }
        }
        if (occluded) continue

        if (nearestDist === null || dist < nearestDist) {
          nearestDist = dist
          nearestSpeed = state.speedMps
        }
      }
    }

    return {
      detected: nearestDist !== null,
      nearestDistanceM: nearestDist,
      targetSpeedMps: nearestSpeed,
    }
  }
}
