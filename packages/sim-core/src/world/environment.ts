import type { EnvironmentSample, SimVec3 } from '@cirku/parts/sdk'
import { createRng, deriveSeed } from '../rng'

/** Scalar physical fields tracked by Cirku's spatial environment model. */
export interface EnvironmentFields {
  /** Temperature in degrees Celsius (°C). */
  readonly temperatureC: number
  /** Relative humidity in percent (`[0, 100]`). */
  readonly humidityPct: number
  /** Illuminance in lux (`>= 0`). */
  readonly lightLux: number
  /** Volumetric soil moisture fraction (`[0, 1]`). */
  readonly soilMoisture: number
}

export type EnvironmentFieldOverrides = Partial<EnvironmentFields>

/** Default indoor ambient conditions when no custom values or zones are configured. */
export const DEFAULT_GLOBAL_ENVIRONMENT: EnvironmentFields = {
  temperatureC: 22,
  humidityPct: 50,
  lightLux: 400,
  soilMoisture: 0.4,
}

/** Gas level of clean air (ppm). The room has no gas field: a sensor's slider or curve sets it. */
export const CLEAN_AIR_PPM = 400

/** Default illuminance (lux) corresponding to normalized light `1.0`. */
export const DEFAULT_LIGHT_REFERENCE_LUX = 1000

export interface BoxZoneShape {
  readonly kind: 'box'
  /** Axis-aligned minimum corner `[x, y, z]` in world metres. */
  readonly min: SimVec3
  /** Axis-aligned maximum corner `[x, y, z]` in world metres. */
  readonly max: SimVec3
}

export interface SphereZoneShape {
  readonly kind: 'sphere'
  /** Sphere center `[x, y, z]` in world metres. */
  readonly center: SimVec3
  /** Sphere radius in metres (`> 0`). */
  readonly radiusM: number
}

export type EnvironmentZoneShape = BoxZoneShape | SphereZoneShape

/** Spatial region overriding one or more environmental fields in world space. */
export interface EnvironmentZone {
  readonly id: string
  readonly name?: string
  readonly shape: EnvironmentZoneShape
  /** One or more field values overridden inside this zone. Unset fields inherit from lower layers. */
  readonly fields: EnvironmentFieldOverrides
  /** Higher priority overrides lower priority (default: `0`). Ties break by smaller volume, then ASCII id. */
  readonly priority?: number
  /** Optional smooth feathering distance outside the zone boundary in metres (default: `0` = crisp). */
  readonly blendRadiusM?: number
  /** Set `false` to temporarily mute this zone without removing it (default: `true`). */
  readonly enabled?: boolean
}

/** Optional hook driving time-varying global ambient fields (e.g. Day/Night cycle in step 3.5). */
export type AmbientFieldProvider = (
  timeNs: bigint,
  base: EnvironmentFields,
) => EnvironmentFieldOverrides

export interface EnvironmentModelOptions {
  /** Base seed for deterministic environmental noise (default: `1`). */
  readonly seed?: number
  /** Initial global ambient values (merged over `DEFAULT_GLOBAL_ENVIRONMENT`). */
  readonly global?: Partial<EnvironmentFields>
  /** Initial spatial zones. */
  readonly zones?: readonly EnvironmentZone[]
  /** Lux value mapped to `lightNormalized = 1.0` (default: `1000`). */
  readonly lightReferenceLux?: number
  /** Optional time-varying ambient field provider. */
  readonly ambientProvider?: AmbientFieldProvider | null
  /** Optional deterministic zero-mean sensor jitter amplitudes per field (default: disabled / 0). */
  readonly noise?: Partial<EnvironmentFields>
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1)
  return c * c * (3 - 2 * c)
}

/** Convert illuminance in lux into a normalized `[0, 1]` intensity. */
export function luxToNormalized(lux: number, referenceLux = DEFAULT_LIGHT_REFERENCE_LUX): number {
  if (!Number.isFinite(lux) || lux <= 0) return 0
  const ref = referenceLux > 0 ? referenceLux : DEFAULT_LIGHT_REFERENCE_LUX
  return clamp(lux / ref, 0, 1)
}

/** Convert a normalized `[0, 1]` light value back into lux. */
export function normalizedToLux(
  normalized: number,
  referenceLux = DEFAULT_LIGHT_REFERENCE_LUX,
): number {
  if (!Number.isFinite(normalized) || normalized <= 0) return 0
  const ref = referenceLux > 0 ? referenceLux : DEFAULT_LIGHT_REFERENCE_LUX
  return clamp(normalized, 0, 1) * ref
}

/** Compute the volume (m³) of a zone shape for deterministic nested-zone precedence. */
export function zoneShapeVolume(shape: EnvironmentZoneShape): number {
  if (shape.kind === 'sphere') {
    const r = Math.max(0, shape.radiusM)
    return (4 / 3) * Math.PI * r * r * r
  }
  const dx = Math.abs(shape.max[0] - shape.min[0])
  const dy = Math.abs(shape.max[1] - shape.min[1])
  const dz = Math.abs(shape.max[2] - shape.min[2])
  return dx * dy * dz
}

/** Euclidean distance in metres from `point` to the closest surface point of `shape` (`0` when inside). */
export function distanceToZoneShape(shape: EnvironmentZoneShape, point: SimVec3): number {
  const [px, py, pz] = point
  if (shape.kind === 'sphere') {
    const dist = Math.hypot(px - shape.center[0], py - shape.center[1], pz - shape.center[2])
    return Math.max(0, dist - Math.max(0, shape.radiusM))
  }
  const minX = Math.min(shape.min[0], shape.max[0])
  const maxX = Math.max(shape.min[0], shape.max[0])
  const minY = Math.min(shape.min[1], shape.max[1])
  const maxY = Math.max(shape.min[1], shape.max[1])
  const minZ = Math.min(shape.min[2], shape.max[2])
  const maxZ = Math.max(shape.min[2], shape.max[2])

  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0
  const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0
  const dz = pz < minZ ? minZ - pz : pz > maxZ ? pz - maxZ : 0
  return Math.hypot(dx, dy, dz)
}

/** Evaluate a zone's influence weight in `[0, 1]` at `point`. */
export function evaluateZoneWeight(zone: EnvironmentZone, point: SimVec3): number {
  if (zone.enabled === false) return 0
  const dist = distanceToZoneShape(zone.shape, point)
  if (dist === 0) return 1
  const blend = zone.blendRadiusM ?? 0
  if (blend <= 0 || dist >= blend) return 0
  return smoothstep01(1 - dist / blend)
}

/** Convenience builder for an axis-aligned box zone centered at `center` with `size` (`[w, h, d]`). */
export function createBoxZone(options: {
  id: string
  name?: string
  center: SimVec3
  size: SimVec3
  fields: EnvironmentFieldOverrides
  priority?: number
  blendRadiusM?: number
  enabled?: boolean
}): EnvironmentZone {
  const [cx, cy, cz] = options.center
  const [hx, hy, hz] = [
    Math.abs(options.size[0]) / 2,
    Math.abs(options.size[1]) / 2,
    Math.abs(options.size[2]) / 2,
  ]
  return {
    id: options.id,
    name: options.name,
    shape: {
      kind: 'box',
      min: [cx - hx, cy - hy, cz - hz],
      max: [cx + hx, cy + hy, cz + hz],
    },
    fields: options.fields,
    priority: options.priority,
    blendRadiusM: options.blendRadiusM,
    enabled: options.enabled,
  }
}

/** Convenience builder for a spherical spatial zone. */
export function createSphereZone(options: {
  id: string
  name?: string
  center: SimVec3
  radiusM: number
  fields: EnvironmentFieldOverrides
  priority?: number
  blendRadiusM?: number
  enabled?: boolean
}): EnvironmentZone {
  return {
    id: options.id,
    name: options.name,
    shape: {
      kind: 'sphere',
      center: options.center,
      radiusM: Math.max(0, options.radiusM),
    },
    fields: options.fields,
    priority: options.priority,
    blendRadiusM: options.blendRadiusM,
    enabled: options.enabled,
  }
}

function sanitizeFields(raw: EnvironmentFields): EnvironmentFields {
  return {
    temperatureC: Number.isFinite(raw.temperatureC)
      ? raw.temperatureC
      : DEFAULT_GLOBAL_ENVIRONMENT.temperatureC,
    humidityPct: clamp(
      Number.isFinite(raw.humidityPct) ? raw.humidityPct : DEFAULT_GLOBAL_ENVIRONMENT.humidityPct,
      0,
      100,
    ),
    lightLux: Math.max(
      0,
      Number.isFinite(raw.lightLux) ? raw.lightLux : DEFAULT_GLOBAL_ENVIRONMENT.lightLux,
    ),
    soilMoisture: clamp(
      Number.isFinite(raw.soilMoisture)
        ? raw.soilMoisture
        : DEFAULT_GLOBAL_ENVIRONMENT.soilMoisture,
      0,
      1,
    ),
  }
}

/**
 * UI-free, strictly deterministic spatial environment model.
 *
 * Evaluates ambient temperature (°C), relative humidity (% RH), light (lux & 0–1 normalized),
 * and soil moisture (0–1 & %) at any 3D world position `(x, y, z)` and virtual timestamp `timeNs`.
 *
 * Overlapping / nested zone precedence (deterministic):
 * 1. Global defaults (optionally modulated by an `AmbientFieldProvider` such as a day/night cycle).
 * 2. Zones applied in order: lower `priority` first -> larger volume first -> ASCII `id` first.
 *    Thus higher-priority zones or smaller nested zones (e.g. a plant pot inside a room) override
 *    outer zones cleanly for any fields they specify while inheriting unspecified fields.
 */
export class EnvironmentModel {
  readonly seed: number
  readonly lightReferenceLux: number

  #global: EnvironmentFields
  #zones = new Map<string, EnvironmentZone>()
  #orderedZones: EnvironmentZone[] = []
  #zonesDirty = false
  #ambientProvider: AmbientFieldProvider | null
  #noise: EnvironmentFieldOverrides

  constructor(options: EnvironmentModelOptions = {}) {
    this.seed = (options.seed ?? 1) >>> 0
    this.lightReferenceLux =
      options.lightReferenceLux && options.lightReferenceLux > 0
        ? options.lightReferenceLux
        : DEFAULT_LIGHT_REFERENCE_LUX
    this.#global = sanitizeFields({
      ...DEFAULT_GLOBAL_ENVIRONMENT,
      ...options.global,
    })
    this.#ambientProvider = options.ambientProvider ?? null
    this.#noise = options.noise ?? {}

    if (options.zones) {
      for (const zone of options.zones) {
        this.addZone(zone)
      }
    }
  }

  getGlobalFields(): EnvironmentFields {
    return this.#global
  }

  setGlobalFields(patch: Partial<EnvironmentFields>): void {
    this.#global = sanitizeFields({
      ...this.#global,
      ...patch,
    })
  }

  setAmbientProvider(provider: AmbientFieldProvider | null): void {
    this.#ambientProvider = provider
  }

  addZone(zone: EnvironmentZone): void {
    if (this.#zones.has(zone.id)) {
      throw new Error(`Environment zone "${zone.id}" already exists.`)
    }
    this.#zones.set(zone.id, zone)
    this.#zonesDirty = true
  }

  updateZone(id: string, patch: Partial<Omit<EnvironmentZone, 'id'>>): boolean {
    const existing = this.#zones.get(id)
    if (!existing) return false
    const updated: EnvironmentZone = {
      ...existing,
      ...patch,
      fields: patch.fields ? { ...existing.fields, ...patch.fields } : existing.fields,
    }
    this.#zones.set(id, updated)
    this.#zonesDirty = true
    return true
  }

  removeZone(id: string): boolean {
    const removed = this.#zones.delete(id)
    if (removed) this.#zonesDirty = true
    return removed
  }

  getZone(id: string): EnvironmentZone | undefined {
    return this.#zones.get(id)
  }

  listZones(): readonly EnvironmentZone[] {
    return this.#getOrderedZones()
  }

  /** Sample environment scalar fields at world position `[x, y, z]` (metres) and virtual time `timeNs`. */
  sample(position: SimVec3, timeNs: bigint = 0n): EnvironmentSample {
    let base = this.#global
    if (this.#ambientProvider) {
      const dynamic = this.#ambientProvider(timeNs, base)
      base = sanitizeFields({ ...base, ...dynamic })
    }

    let temperatureC = base.temperatureC
    let humidityPct = base.humidityPct
    let lightLux = base.lightLux
    let soilMoisture = base.soilMoisture
    let activeZoneId = 'global'

    for (const zone of this.#getOrderedZones()) {
      const w = evaluateZoneWeight(zone, position)
      if (w <= 0) continue

      if (zone.fields.temperatureC !== undefined) {
        temperatureC = lerp(temperatureC, zone.fields.temperatureC, w)
      }
      if (zone.fields.humidityPct !== undefined) {
        humidityPct = lerp(humidityPct, clamp(zone.fields.humidityPct, 0, 100), w)
      }
      if (zone.fields.lightLux !== undefined) {
        lightLux = lerp(lightLux, Math.max(0, zone.fields.lightLux), w)
      }
      if (zone.fields.soilMoisture !== undefined) {
        soilMoisture = lerp(soilMoisture, clamp(zone.fields.soilMoisture, 0, 1), w)
      }
      // Track the highest-precedence zone with meaningful influence (>= 0.5)
      if (w >= 0.5) {
        activeZoneId = zone.id
      }
    }

    // Optional deterministic stateless noise keyed by (seed, quantized position, 1 ms time bucket)
    if (
      (this.#noise.temperatureC ?? 0) > 0 ||
      (this.#noise.humidityPct ?? 0) > 0 ||
      (this.#noise.lightLux ?? 0) > 0 ||
      (this.#noise.soilMoisture ?? 0) > 0
    ) {
      const qx = Math.round(position[0] * 1000)
      const qy = Math.round(position[1] * 1000)
      const qz = Math.round(position[2] * 1000)
      const tMs = timeNs / 1_000_000n
      const sampleSeed = deriveSeed(this.seed, `env:${qx},${qy},${qz}:${tMs.toString()}`)
      const rng = createRng(sampleSeed)
      const signed = () => rng.next() * 2 - 1

      if ((this.#noise.temperatureC ?? 0) > 0) {
        temperatureC += signed() * this.#noise.temperatureC!
      }
      if ((this.#noise.humidityPct ?? 0) > 0) {
        humidityPct += signed() * this.#noise.humidityPct!
      }
      if ((this.#noise.lightLux ?? 0) > 0) {
        lightLux += signed() * this.#noise.lightLux!
      }
      if ((this.#noise.soilMoisture ?? 0) > 0) {
        soilMoisture += signed() * this.#noise.soilMoisture!
      }
    }

    humidityPct = clamp(humidityPct, 0, 100)
    lightLux = Math.max(0, lightLux)
    soilMoisture = clamp(soilMoisture, 0, 1)

    return {
      temperatureC,
      humidityPct,
      lightLux,
      lightNormalized: luxToNormalized(lightLux, this.lightReferenceLux),
      soilMoisture,
      soilMoisturePct: soilMoisture * 100,
      gasPpm: CLEAN_AIR_PPM,
      zoneId: activeZoneId,
    }
  }

  #getOrderedZones(): EnvironmentZone[] {
    if (this.#zonesDirty) {
      this.#orderedZones = [...this.#zones.values()].sort((a, b) => {
        const pa = a.priority ?? 0
        const pb = b.priority ?? 0
        if (pa !== pb) return pa - pb
        const va = zoneShapeVolume(a.shape)
        const vb = zoneShapeVolume(b.shape)
        // Larger (outer) zones apply first so smaller nested zones override them
        if (Math.abs(va - vb) > 1e-12) return vb - va
        return compareAscii(a.id, b.id)
      })
      this.#zonesDirty = false
    }
    return this.#orderedZones
  }
}
