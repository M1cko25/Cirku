import { soilSensePosition } from '@cirku/parts/behaviours'
import { computeForwardVector, type EnvironmentSample } from '@cirku/parts/sdk'
import {
  fireBoxes,
  movingModelIds,
  resolveMovingObject,
  type DayLengthPreset,
  type DayNightSettings,
  type Environment,
  type EnvironmentZoneRecord,
  type PartInstance,
  type ProjectDocument,
  type SceneModel,
  type WalkingPersonRecord,
} from '@cirku/project-format'
import {
  CLEAN_AIR_PPM,
  DayNightCycle,
  EnvironmentModel,
  FireSimulation,
  WalkingPersonAgent,
  WaterSimulation,
  WorldSimulation,
  type EnvironmentZone,
  type WalkingPersonState,
  type WaterPartRef,
} from '@cirku/sim-core'
import { computeWorldObstaclesForModels } from './modelImportService'

export const DAY_LENGTH_PRESET_SECONDS: Record<Exclude<DayLengthPreset, 'custom'>, number> = {
  '24h': 86_400,
  '10m': 600,
  '1m': 60,
}

export const DEFAULT_DAY_NIGHT_SETTINGS: DayNightSettings = {
  enabled: false,
  startHour: 12,
  dayLengthPreset: '10m',
  dayLengthSimSeconds: 600,
}

export const DEFAULT_SOIL_MOISTURE_PCT = 40

export const SENSOR_PART_IDS = new Set([
  'dht22',
  'dht11',
  'hat_sense',
  'ldr_module',
  'ldr_bare',
  'pir_hcsr501',
  'ultrasonic_hcsr04',
  'soil_moisture',
  'soil_module',
  'soil_probe',
  'mq135',
  'mq2',
  'flame_sensor',
  'ir_obstacle',
  'water_level_sensor',
  'float_switch',
  'rain_sensor',
  'water_flow_sensor',
  'turbidity_sensor',
  'salinity_sensor',
])

export function isSensorPartId(partId: string): boolean {
  return SENSOR_PART_IDS.has(partId)
}

export function getDayNightSettings(env: Environment): DayNightSettings {
  return env.dayNight ? { ...env.dayNight } : { ...DEFAULT_DAY_NIGHT_SETTINGS }
}

export function formatHourOfDay(hour: number): string {
  const wrapped = ((hour % 24) + 24) % 24
  const totalMinutes = Math.round(wrapped * 60) % (24 * 60)
  const hh = Math.floor(totalMinutes / 60)
  const mm = totalMinutes % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function isDaylightHour(hour: number): boolean {
  const wrapped = ((hour % 24) + 24) % 24
  return wrapped >= 6 && wrapped <= 18
}

function projectZoneToSimZone(zone: EnvironmentZoneRecord): EnvironmentZone {
  return {
    id: zone.id,
    name: zone.name,
    shape: zone.shape,
    fields: {
      temperatureC: zone.fields.temperatureC,
      humidityPct: zone.fields.humidityPct,
      lightLux: zone.fields.lightLux,
      soilMoisture:
        zone.fields.soilMoisturePct !== undefined ? zone.fields.soilMoisturePct / 100 : undefined,
    },
    priority: zone.priority,
    blendRadiusM: zone.blendRadiusM,
    enabled: zone.enabled ?? true,
  }
}

function simBody(person: WalkingPersonRecord, models: readonly SceneModel[]) {
  const { kind, shape, warm, wayBack } = resolveMovingObject(person, models)
  return { kind, shape, warm, wayBack }
}

function projectPersonToSimAgent(
  person: WalkingPersonRecord,
  models: readonly SceneModel[],
): WalkingPersonAgent {
  return new WalkingPersonAgent({
    ...simBody(person, models),
    id: person.id,
    name: person.name,
    waypoints: person.waypoints,
    speedMps: person.speedMps,
    loopMode: person.loopMode,
    paused: person.paused,
    enabled: person.visible,
  })
}

/** The parts of a project the world simulation reads (a `ProjectDocument` fits). */
export interface WorldProjectInput {
  readonly environment: Environment
  readonly scene: { readonly models?: readonly SceneModel[] }
  /** Where the parts are: the water needs to know what stands in it. */
  readonly parts?: readonly Pick<PartInstance, 'id' | 'partId' | 'transform' | 'properties'>[]
}

function waterPartRefs(project: WorldProjectInput): WaterPartRef[] {
  return (project.parts ?? []).map((p) => ({
    id: p.id,
    partId: p.partId,
    position: p.transform.position,
    properties: p.properties,
  }))
}

/** Imported models that stand still: files of moving objects are not scenery. */
export function sceneryModels(project: WorldProjectInput): readonly SceneModel[] {
  const moving = movingModelIds(project.environment.people)
  const models = project.scene.models ?? []
  return moving.size > 0 ? models.filter((m) => !moving.has(m.id)) : models
}

/** Build a fresh deterministic `WorldSimulation` hydrated from a `ProjectDocument`. */
export function buildWorldSimulationFromProject(
  project: WorldProjectInput,
  seed = 1,
): WorldSimulation {
  const env = project.environment
  const dn = getDayNightSettings(env)
  const zones = (env.zones ?? []).map(projectZoneToSimZone)
  const people = (env.people ?? []).map((p) =>
    projectPersonToSimAgent(p, project.scene.models ?? []),
  )

  const envModel = new EnvironmentModel({
    seed,
    global: {
      temperatureC: env.temperatureC,
      humidityPct: env.humidityPct,
      lightLux: env.lightLux,
      soilMoisture: (env.soilMoisturePct ?? DEFAULT_SOIL_MOISTURE_PCT) / 100,
    },
    zones,
  })

  const dayNight = dn.enabled
    ? new DayNightCycle({
        enabled: true,
        startHour: dn.startHour,
        dayLengthSimSeconds: dn.dayLengthSimSeconds,
      })
    : null

  const obstacles = computeWorldObstaclesForModels(sceneryModels(project))

  return new WorldSimulation({
    environment: envModel,
    dayNight,
    people,
    obstacles,
    water: new WaterSimulation(env.water, waterPartRefs(project)),
    fire: new FireSimulation(env.fire, fireBoxes(project)),
  })
}

/**
 * Sync live user edits from `ProjectDocument` into an active `WorldSimulation` while running
 * so sensors pick up changed zone values, day/night settings, or walking-person updates on their next read.
 */
export function syncWorldSimulationFromProject(
  world: WorldSimulation,
  project: WorldProjectInput,
  simTimeNs: bigint,
): void {
  const env = project.environment
  world.environment.setGlobalFields({
    temperatureC: env.temperatureC,
    humidityPct: env.humidityPct,
    lightLux: env.lightLux,
    soilMoisture: (env.soilMoisturePct ?? DEFAULT_SOIL_MOISTURE_PCT) / 100,
  })

  const dn = getDayNightSettings(env)
  if (dn.enabled) {
    const existing = world.dayNight
    if (existing) {
      existing.setEnabled(true)
      existing.setStartHour(dn.startHour)
      existing.setDayLengthSimSeconds(dn.dayLengthSimSeconds)
    } else {
      world.setDayNight(
        new DayNightCycle({
          enabled: true,
          startHour: dn.startHour,
          dayLengthSimSeconds: dn.dayLengthSimSeconds,
        }),
      )
    }
  } else if (world.dayNight) {
    world.setDayNight(null)
  }

  // Reconcile zones
  const desiredZones = env.zones ?? []
  const desiredZoneIds = new Set(desiredZones.map((z) => z.id))
  for (const existing of world.environment.listZones()) {
    if (!desiredZoneIds.has(existing.id)) {
      world.environment.removeZone(existing.id)
    }
  }
  for (const z of desiredZones) {
    const simZone = projectZoneToSimZone(z)
    if (world.environment.getZone(z.id)) {
      world.environment.removeZone(z.id)
    }
    world.environment.addZone(simZone)
  }

  // Reconcile walking people
  const desiredPeople = env.people ?? []
  const desiredPersonIds = new Set(desiredPeople.map((p) => p.id))
  for (const existing of world.listPeople()) {
    if (!desiredPersonIds.has(existing.id)) {
      world.removePerson(existing.id)
    }
  }
  for (const p of desiredPeople) {
    const existing = world.getPerson(p.id)
    if (!existing) {
      const created = projectPersonToSimAgent(p, project.scene.models ?? [])
      if (p.paused) created.setPaused(true, simTimeNs)
      world.addPerson(created)
    } else {
      existing.setWaypoints(p.waypoints)
      existing.setBody(simBody(p, project.scene.models ?? []))
      if (existing.speedMps !== p.speedMps) existing.setSpeedMps(p.speedMps, simTimeNs)
      existing.setLoopMode(p.loopMode)
      existing.setEnabled(p.visible)
      if (existing.paused !== p.paused) {
        existing.setPaused(p.paused, simTimeNs)
      }
    }
  }

  world.water.update(env.water, project.parts ? waterPartRefs(project) : undefined)

  world.fire.update(env.fire, fireBoxes(project))

  // Reconcile imported room/obstacle colliders
  const desiredObstacles = computeWorldObstaclesForModels(sceneryModels(project))
  const desiredObsIds = new Set(desiredObstacles.map((o) => o.id))
  for (const existing of world.listObstacles()) {
    if (!desiredObsIds.has(existing.id)) {
      world.removeObstacle(existing.id)
    }
  }
  for (const obs of desiredObstacles) {
    if (world.listObstacles().some((o) => o.id === obs.id)) {
      world.removeObstacle(obs.id)
    }
    world.addObstacle(obs)
  }
}

export function evaluateCurrentHour(project: ProjectDocument, simTimeNs: bigint): number {
  const dn = getDayNightSettings(project.environment)
  if (!dn.enabled) return dn.startHour
  const cycle = new DayNightCycle({
    enabled: true,
    startHour: dn.startHour,
    dayLengthSimSeconds: dn.dayLengthSimSeconds,
  })
  return cycle.getHourAt(simTimeNs)
}

export function evaluatePeopleForProject(
  project: ProjectDocument,
  simTimeNs: bigint,
  activeWorld?: WorldSimulation | null,
): WalkingPersonState[] {
  if (activeWorld) {
    return activeWorld.evaluatePeople(simTimeNs)
  }
  const people = project.environment.people ?? []
  return people.map((p) =>
    projectPersonToSimAgent(p, project.scene.models ?? []).evaluate(simTimeNs),
  )
}

const DEFAULT_ZONE_TEMPLATES: readonly {
  name: string
  min: [number, number, number]
  max: [number, number, number]
  fields: { temperatureC: number; humidityPct: number; lightLux: number; soilMoisturePct: number }
}[] = [
  {
    name: 'Room',
    min: [-1.5, 0, -1.5],
    max: [1.5, 2.4, 1.5],
    fields: { temperatureC: 23, humidityPct: 50, lightLux: 400, soilMoisturePct: 40 },
  },
  {
    name: 'Outside',
    min: [-4, 0, -4],
    max: [4, 3.2, 4],
    fields: { temperatureC: 28, humidityPct: 60, lightLux: 950, soilMoisturePct: 35 },
  },
  {
    name: 'Plant pot',
    min: [-0.25, 0, 0.25],
    max: [0.25, 0.4, 0.75],
    fields: { temperatureC: 22, humidityPct: 68, lightLux: 450, soilMoisturePct: 72 },
  },
]

export function createDefaultZonePayload(
  existingZones: readonly EnvironmentZoneRecord[],
  id: string = crypto.randomUUID(),
): EnvironmentZoneRecord {
  const usedNames = new Set(existingZones.map((z) => z.name.trim().toLowerCase()))
  const template = DEFAULT_ZONE_TEMPLATES.find((t) => !usedNames.has(t.name.toLowerCase()))
  if (template) {
    return {
      id,
      name: template.name,
      shape: { kind: 'box', min: [...template.min], max: [...template.max] },
      fields: { ...template.fields },
      enabled: true,
    }
  }
  let idx = existingZones.length + 1
  while (usedNames.has(`zone ${idx}`)) idx++
  const offset = ((existingZones.length % 4) - 1.5) * 0.4
  return {
    id,
    name: `Zone ${idx}`,
    shape: {
      kind: 'box',
      min: [offset - 0.6, 0, -0.6],
      max: [offset + 0.6, 1.6, 0.6],
    },
    fields: { temperatureC: 24, humidityPct: 50, lightLux: 400, soilMoisturePct: 40 },
    enabled: true,
  }
}

export interface ZoneSparklineSample {
  timeSec: number
  temperatureC: number
  humidityPct: number
  lightLux: number
  soilMoisturePct: number
}

export const SPARKLINE_WINDOW_SEC = 60

export function appendSparklineSample(
  history: readonly ZoneSparklineSample[],
  sample: ZoneSparklineSample,
  windowSec = SPARKLINE_WINDOW_SEC,
): ZoneSparklineSample[] {
  const cutoff = sample.timeSec - windowSec
  const kept = history.filter((s) => s.timeSec >= cutoff && s.timeSec <= sample.timeSec)
  const last = kept[kept.length - 1]
  if (last && Math.abs(last.timeSec - sample.timeSec) < 0.2) {
    return [...kept.slice(0, -1), sample]
  }
  return [...kept, sample]
}

export function buildSparklineSvgPoints(
  values: readonly number[],
  width: number,
  height: number,
  minVal: number,
  maxVal: number,
): string {
  if (values.length === 0) return ''
  const span = maxVal - minVal > 1e-6 ? maxVal - minVal : 1
  const padY = 2
  const usableH = Math.max(1, height - padY * 2)
  if (values.length === 1) {
    const norm = Math.min(1, Math.max(0, (values[0]! - minVal) / span))
    const y = Math.round((padY + usableH * (1 - norm)) * 10) / 10
    return `0,${y} ${width},${y}`
  }
  return values
    .map((v, idx) => {
      const x = Math.round((idx / (values.length - 1)) * width * 10) / 10
      const norm = Math.min(1, Math.max(0, (v - minVal) / span))
      const y = Math.round((padY + usableH * (1 - norm)) * 10) / 10
      return `${x},${y}`
    })
    .join(' ')
}

export interface SensorReadingTile {
  label: string
  value: string
  unit?: string
  accent?: 'normal' | 'active'
}

export interface SensorInspectorTelemetry {
  tiles: SensorReadingTile[]
  environmentHere: {
    zoneId: string
    zoneName: string
    temperatureC: number
    humidityPct: number
    lightLux: number
    soilMoisturePct: number
    gasPpm: number
  }
}

/** Live readings a sensor's behaviour reports (`visual.readings`). */
export type SensorReadings = Readonly<Record<string, unknown>>

function voltTile(label: string, readings: SensorReadings | undefined): SensorReadingTile {
  return readings?.powered === true
    ? { label, value: Number(readings.voltageV ?? 0).toFixed(2), unit: 'V' }
    : { label, value: 'No power' }
}

export function evaluateSensorInspectorTelemetry(
  part: PartInstance,
  world: WorldSimulation,
  project: ProjectDocument,
  simTimeNs: bigint,
  /** Sensor sliders and curves (Phase 8, 8.4): what the sensor reads instead of the room. */
  override?: (
    partInstanceId: string,
    sample: EnvironmentSample,
    timeNs: bigint,
  ) => EnvironmentSample,
  /** What the part itself reports: supply, output voltage, obstacle in front. */
  readings?: SensorReadings,
): SensorInspectorTelemetry | null {
  if (!isSensorPartId(part.partId)) return null

  const pos = soilSensePosition(part, project.parts, project.wires)
  const room = world.sampleEnvironment(pos, simTimeNs)
  const sample = override ? override(part.id, room, simTimeNs) : room
  const matchedZone =
    sample.zoneId === 'global'
      ? null
      : (project.environment.zones ?? []).find((z) => z.id === sample.zoneId)
  const zoneName = matchedZone?.name ?? 'Global ambient'

  const forward = computeForwardVector(part.transform.rotation)
  const tiles: SensorReadingTile[] = []

  switch (part.partId) {
    case 'dht22':
    case 'dht11': {
      tiles.push(
        { label: 'Temperature', value: sample.temperatureC.toFixed(1), unit: '°C' },
        { label: 'Humidity', value: String(Math.round(sample.humidityPct)), unit: '%' },
      )
      break
    }
    case 'ldr_module':
    case 'ldr_bare': {
      tiles.push({ label: 'Light', value: String(Math.round(sample.lightLux)), unit: 'lux' })
      break
    }
    case 'pir_hcsr501': {
      const rangeM = typeof part.properties.range_m === 'number' ? part.properties.range_m : 5
      const fovDeg = typeof part.properties.fov_deg === 'number' ? part.properties.fov_deg : 110
      const motion = world.senseMotion(pos, forward, fovDeg, rangeM, simTimeNs)
      tiles.push({
        label: 'Motion',
        value: motion.detected ? 'Detected' : 'Clear',
        accent: motion.detected ? 'active' : 'normal',
      })
      if (motion.nearestDistanceM !== null) {
        tiles.push({
          label: 'Target',
          value: motion.nearestDistanceM.toFixed(2),
          unit: 'm',
        })
      }
      break
    }
    case 'ultrasonic_hcsr04': {
      const maxRangeM =
        typeof part.properties.max_range_m === 'number' ? part.properties.max_range_m : 4
      const hit = world.raycast(pos, forward, maxRangeM, simTimeNs)
      tiles.push({
        label: 'Distance',
        value: hit ? `${Math.round(hit.distanceM * 100)}` : 'Clear',
        unit: hit ? 'cm' : undefined,
        accent: hit ? 'active' : 'normal',
      })
      break
    }
    case 'soil_moisture':
    case 'soil_module':
    case 'soil_probe': {
      tiles.push({
        label: 'Soil moisture',
        value: String(Math.round(sample.soilMoisturePct)),
        unit: '%',
      })
      break
    }
    case 'mq135':
    case 'mq2': {
      const powered = readings?.powered === true
      tiles.push({
        label: part.partId === 'mq2' ? 'Smoke' : 'Gas level',
        value: String(
          Math.round(
            part.partId === 'mq2' ? Math.max(0, sample.gasPpm - CLEAN_AIR_PPM) : sample.gasPpm,
          ),
        ),
        unit: 'ppm',
        accent: readings?.alarm === true ? 'active' : 'normal',
      })
      tiles.push(
        powered
          ? { label: 'AO', value: Number(readings?.voltageV ?? 0).toFixed(2), unit: 'V' }
          : { label: 'AO', value: 'No power' },
      )
      break
    }
    case 'flame_sensor': {
      const seen = Number(readings?.flamePct ?? 0)
      tiles.push(
        {
          label: 'Flame',
          value: seen > 0 ? String(seen) : 'None',
          unit: seen > 0 ? '%' : undefined,
          accent: readings?.alarm === true ? 'active' : 'normal',
        },
        voltTile('AO', readings),
      )
      break
    }
    case 'water_level_sensor': {
      tiles.push(
        { label: 'Covered', value: String(readings?.coveredPct ?? 0), unit: '%' },
        voltTile('Signal', readings),
      )
      break
    }
    case 'float_switch': {
      const floating = readings?.floating === true
      tiles.push(
        {
          label: 'Float',
          value: floating ? 'Up' : 'Down',
          accent: floating ? 'active' : 'normal',
        },
        { label: 'Contact', value: readings?.closed === true ? 'Closed' : 'Open' },
      )
      break
    }
    case 'rain_sensor': {
      tiles.push(
        {
          label: 'Wet',
          value: String(readings?.wetPct ?? 0),
          unit: '%',
          accent: readings?.alarm === true ? 'active' : 'normal',
        },
        voltTile('AO', readings),
      )
      break
    }
    case 'water_flow_sensor': {
      tiles.push(
        {
          label: readings?.tooSlow === true ? 'Flow (too slow)' : 'Flow',
          value: Number(readings?.flowLpm ?? 0).toFixed(2),
          unit: 'L/min',
        },
        readings?.powered === true
          ? { label: 'Pulses', value: String(readings.pulseHz ?? 0), unit: 'Hz' }
          : { label: 'Pulses', value: 'No power' },
      )
      break
    }
    case 'turbidity_sensor': {
      tiles.push(
        readings?.inWater === true
          ? {
              label: 'Cloudiness',
              value: String(readings.ntu ?? 0),
              unit: 'NTU',
              accent: readings.alarm === true ? 'active' : 'normal',
            }
          : { label: 'Cloudiness', value: 'Not in water' },
        voltTile('AO', readings),
      )
      break
    }
    case 'salinity_sensor': {
      tiles.push(
        readings?.inWater === true
          ? { label: 'Salt', value: String(readings.saltPpt ?? 0), unit: 'g/L' }
          : { label: 'Salt', value: 'Not in water' },
        voltTile('AO', readings),
      )
      break
    }
    case 'ir_obstacle': {
      const obstacle = readings?.obstacle === true
      tiles.push({
        label: 'In front',
        value: readings?.powered !== true ? 'No power' : obstacle ? 'Obstacle' : 'Clear',
        accent: obstacle ? 'active' : 'normal',
      })
      const distanceM = Number(readings?.distanceM ?? -1)
      if (obstacle && distanceM >= 0) {
        tiles.push({ label: 'Distance', value: (distanceM * 100).toFixed(1), unit: 'cm' })
      }
      break
    }
  }

  return {
    tiles,
    environmentHere: {
      gasPpm: sample.gasPpm,
      zoneId: sample.zoneId,
      zoneName,
      temperatureC: sample.temperatureC,
      humidityPct: sample.humidityPct,
      lightLux: sample.lightLux,
      soilMoisturePct: sample.soilMoisturePct,
    },
  }
}
