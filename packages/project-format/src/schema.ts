import { z } from 'zod'

/** Bump when the document shape changes, and add a migration in migrations.ts. */
export const PROJECT_SCHEMA_VERSION = 2

const id = z.string().min(1).max(64)
const vec3 = z.tuple([z.number(), z.number(), z.number()])
/** Quaternion [x, y, z, w]. */
const quat = z.tuple([z.number(), z.number(), z.number(), z.number()])

/** Position in metres (ADR-006), rotation as a quaternion, uniform scale. */
export const transformSchema = z.object({
  position: vec3,
  rotation: quat,
  scale: z.number().positive(),
})

/**
 * Where an expansion board is mounted (9.10, ADR-091): the host part instance and which of the
 * host's headers it sits on (`arduino_r3`, later `pi_40pin`, ...). The board's own transform stays
 * a world transform; the Project API keeps it snapped to the host and moves it with the host.
 */
export const partMountSchema = z.object({
  hostId: id,
  header: z.string().min(1).max(64),
  /** Joined by a ribbon cable (the GPIO breakout): it keeps its own position and does not follow the host. */
  ribbon: z.boolean().optional(),
})

/** One placed component. `partId` points at a part.json in the parts library. */
export const partInstanceSchema = z.object({
  id,
  partId: z.string().min(1),
  name: z.string().min(1).max(100),
  transform: transformSchema,
  /** Overrides of the part's default properties (colour, resistance, I2C address...). */
  properties: z.record(z.string(), z.unknown()),
  /** Custom pin labels shown in the inspector, keyed by pin id. */
  pinLabels: z.record(z.string(), z.string()),
  /** Set when this expansion board (shield, HAT, ...) is mounted on a host part (format 2). */
  mount: partMountSchema.optional(),
})

/** A programmable board: links a placed part to its firmware. */
export const deviceSchema = z.object({
  id,
  partInstanceId: id,
  language: z.enum(['arduino', 'micropython', 'python']),
  /** Path of the main source file in `files`. */
  mainFile: z.string().min(1),
})

export const pinRefSchema = z.object({
  partInstanceId: id,
  pinId: z.string().min(1),
})

export const wireStyleSchema = z.enum(['curved', 'straight', 'bent'])

/** Which way a Bent wire turns at each corner: auto, X first or Z first (top view). */
export const wireBendCornerSchema = z.enum(['auto', 'x', 'z'])

/** Jumper end type: a metal pin (male) or a socket housing (female). */
export const wireEndTypeSchema = z.enum(['male', 'female'])

export const wireSchema = z.object({
  id,
  from: pinRefSchema,
  to: pinRefSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** Optional bend points in the 2D wiring view, in millimetres. */
  bends: z.array(z.tuple([z.number(), z.number()])),
  /** 3D visual cable style (default: 'curved'). */
  style: wireStyleSchema.optional(),
  /** Optional user-defined net label (defaults to the board/source pin name in the UI). */
  netName: z.string().max(64).optional(),
  /** Optional 3D bend waypoints in world metres for 3D cable routing. */
  bends3d: z.array(vec3).optional(),
  /** Optional jumper end types; absent = picked from what the end plugs into (Jumper Wires v1). */
  endA: wireEndTypeSchema.optional(),
  endB: wireEndTypeSchema.optional(),
  /** Bent wires: which way each corner turns; absent = auto (Wire Hop-overs v1). */
  bendCorner: wireBendCornerSchema.optional(),
})

export const cameraPresetSchema = z.enum(['orbit', 'top', 'front'])

export const cameraSchema = z.object({
  preset: cameraPresetSchema,
  position: vec3,
  target: vec3,
})

export const modelSourceFormatSchema = z.enum(['glb', 'gltf', 'obj', 'stl'])
export const modelUnitScaleSchema = z.enum(['mm', 'cm', 'm', 'in'])
export const modelRoleSchema = z.enum(['room', 'obstacle', 'prop'])
export const surfaceMaterialKindSchema = z.enum([
  'wood',
  'glass',
  'concrete',
  'metal',
  'fabric',
  'plant',
])

export const modelSurfaceAssignmentSchema = z.object({
  meshName: z.string().min(1),
  material: surfaceMaterialKindSchema,
})

export const modelMountPointSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  position: vec3,
  normal: vec3,
})

export const modelMovingPartSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  meshName: z.string().min(1),
  kind: z.enum(['hinge', 'slide']),
  axis: z.enum(['x', 'y', 'z']),
  min: z.number(),
  max: z.number(),
  value: z.number(),
})

export const modelColliderBoxSchema = z.object({
  id,
  min: vec3,
  max: vec3,
  kind: z.string().optional(),
})

export const modelSetupSchema = z.object({
  surfaces: z.array(modelSurfaceAssignmentSchema),
  mountPoints: z.array(modelMountPointSchema),
  movingParts: z.array(modelMovingPartSchema),
  colliders: z.array(modelColliderBoxSchema),
})

export const burnMaterialSchema = z.enum(['paper', 'wood', 'fabric'])
/** What something is made of and how long it burns once fire reached it (ADR-106). */
export const burnSchema = z.object({
  material: burnMaterialSchema,
  burnSec: z.number().min(1).max(3600),
})

export const sceneModelSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  sourceFileName: z.string().min(1),
  sourcePath: z.string().optional(),
  sourceFormat: modelSourceFormatSchema,
  unitScale: modelUnitScaleSchema,
  glbBase64: z.string().min(1),
  transform: transformSchema,
  orientationDeg: vec3,
  locked: z.boolean(),
  visible: z.boolean(),
  role: modelRoleSchema,
  sizeM: vec3,
  triangleCount: z.number().int().min(0),
  setup: modelSetupSchema.optional(),
  /** "Can burn"; absent = fire does not touch it. */
  burn: burnSchema.optional(),
})

export const sceneSchema = z.object({
  camera: cameraSchema,
  gridSnapM: z.number().positive(),
  models: z.array(sceneModelSchema).optional(),
})

export const dayLengthPresetSchema = z.enum(['24h', '10m', '1m', 'custom'])

export const dayNightSettingsSchema = z.object({
  enabled: z.boolean(),
  startHour: z.number().min(0).max(24),
  dayLengthPreset: dayLengthPresetSchema,
  dayLengthSimSeconds: z.number().positive(),
})

export const environmentZoneFieldsSchema = z.object({
  temperatureC: z.number().optional(),
  humidityPct: z.number().min(0).max(100).optional(),
  lightLux: z.number().min(0).optional(),
  soilMoisturePct: z.number().min(0).max(100).optional(),
})

export const environmentZoneShapeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('box'),
    min: vec3,
    max: vec3,
  }),
  z.object({
    kind: z.literal('sphere'),
    center: vec3,
    radiusM: z.number().positive(),
  }),
])

export const environmentZoneSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  shape: environmentZoneShapeSchema,
  fields: environmentZoneFieldsSchema,
  priority: z.number().int().optional(),
  blendRadiusM: z.number().min(0).optional(),
  enabled: z.boolean().optional(),
})

export const personSpeedPresetSchema = z.enum(['slow', 'walk', 'run'])
export const personLoopModeSchema = z.enum(['loop', 'ping-pong', 'once'])

/** What a moving object looks like (ADR-103). `model` shows an imported file from `scene.models`. */
export const movingObjectKindSchema = z.enum(['person', 'car', 'ball', 'model'])
/** Back-and-forth paths: turn around at the end, or drive back in reverse. */
export const movingObjectWayBackSchema = z.enum(['turn', 'reverse'])

/**
 * A thing that moves along a path while the simulation runs. The fields after `visible` came with
 * v1.0.4 and are optional: without them it is a 1.70 m walking person, as in older projects, and
 * older versions of the app read a newer file by ignoring them.
 */
export const walkingPersonSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  waypoints: z.array(vec3).min(1),
  speedPreset: personSpeedPresetSchema,
  speedMps: z.number().min(0),
  loopMode: personLoopModeSchema,
  paused: z.boolean(),
  visible: z.boolean(),
  kind: movingObjectKindSchema.optional(),
  /** Person: height. Car: length. Ball: diameter. Own file: longest side. Metres. */
  sizeM: z.number().min(0.01).max(20).optional(),
  /** Gives off heat, so PIR sensors see it move. */
  warm: z.boolean().optional(),
  wayBack: movingObjectWayBackSchema.optional(),
  /** `scene.models` entry shown when `kind` is `model`. */
  modelId: id.optional(),
})

/** What a hose ends at: a tank, pot or tap by id, a part by id, or a spot on the floor. */
const waterEndSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), id }),
  z.object({ kind: z.literal('part'), id }),
  z.object({ kind: z.literal('floor'), position: vec3 }),
])

const waterItemBase = {
  id,
  name: z.string().min(1).max(100),
  /** Middle of the bottom, metres. `y` above 0 puts it on a stand. */
  position: vec3,
}

export const waterLeakSchema = z.enum(['off', 'drip', 'hole'])
export const waterRainSchema = z.enum(['off', 'light', 'medium', 'heavy'])
export const potDryingSchema = z.enum(['off', 'slow', 'fast'])

export const waterTankSchema = z.object({
  kind: z.literal('tank'),
  ...waterItemBase,
  shape: z.enum(['box', 'round']),
  /** Inside size, metres. A round tank uses the width as its diameter. */
  widthM: z.number().min(0.03).max(5),
  depthM: z.number().min(0.03).max(5),
  heightM: z.number().min(0.03).max(5),
  /** Water at the start of a run. */
  litres: z.number().min(0).max(125_000),
  /** Cloudiness at the start of a run, NTU. */
  ntu: z.number().min(0).max(3000).optional(),
  /** Salt at the start of a run, grams per litre (sea water = 35). */
  saltPpt: z.number().min(0).max(40).optional(),
  leak: waterLeakSchema.optional(),
  leakHeightM: z.number().min(0).max(5).optional(),
  /** Keeps rain out. */
  lid: z.boolean().optional(),
  /** Holder on the rim that points an HC-SR04 at the water. */
  sensorHolder: z.boolean().optional(),
})

export const plantPotSchema = z.object({
  kind: z.literal('pot'),
  ...waterItemBase,
  /** Top diameter, metres. */
  widthM: z.number().min(0.03).max(3),
  heightM: z.number().min(0.03).max(3),
  soilMoisturePct: z.number().min(0).max(100),
  drying: potDryingSchema.optional(),
})

export const waterTapSchema = z.object({
  kind: z.literal('tap'),
  ...waterItemBase,
  flowLpm: z.number().min(0).max(100),
  open: z.boolean().optional(),
})

export const waterItemSchema = z.discriminatedUnion('kind', [
  waterTankSchema,
  plantPotSchema,
  waterTapSchema,
])

/** `from` is a pump, valve or flow sensor (part), or a tank outlet or tap (item). */
export const waterHoseSchema = z.object({ id, from: waterEndSchema, to: waterEndSchema })

/** Tanks, plant pots, taps, hoses and rain (Water Simulation v1, ADR-104). */
export const waterSettingsSchema = z.object({
  rain: waterRainSchema.optional(),
  /** Simulated seconds one hour of rain takes (60 = "1 hour of rain lasts 1 min"). */
  rainHourSec: z.number().min(1).max(3600).optional(),
  items: z.array(waterItemSchema).optional(),
  hoses: z.array(waterHoseSchema).optional(),
})

export const fireKindSchema = z.enum(['candle', 'fire', 'smoke', 'box'])
/** Lit when the run starts, after `delaySec`, or only by hand. */
export const fireStartSchema = z.enum(['run', 'delay', 'hand'])
export const smokeClearingSchema = z.enum(['slow', 'normal', 'fast'])

export const fireItemSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  kind: fireKindSchema,
  /** Middle of the bottom, metres. */
  position: vec3,
  /** Width of a fire at full size, metres. A candle has a fixed size. */
  sizeM: z.number().min(0.05).max(1).optional(),
  /** Smoke it makes: 0 (low) to 1 (heavy). */
  smoke: z.number().min(0).max(1).optional(),
  start: fireStartSchema.optional(),
  delaySec: z.number().min(0).max(3600).optional(),
  /** Seconds until a fire has its full size; 0 or absent = at once. */
  growSec: z.number().min(0).max(3600).optional(),
  /** Burnable box: width, height and depth, metres. */
  boxM: z
    .tuple([z.number().min(0.02).max(5), z.number().min(0.02).max(5), z.number().min(0.02).max(5)])
    .optional(),
  /** Burnable box: false makes it a plain box. */
  canBurn: z.boolean().optional(),
  burn: burnSchema.optional(),
})

/** Fires and smoke in the room (Fire and Smoke Simulation v1, ADR-106). */
export const fireSettingsSchema = z.object({
  items: z.array(fireItemSchema).optional(),
  /** Width, depth and height of the room the smoke collects in, metres, around the middle. */
  roomM: z
    .tuple([z.number().min(1).max(50), z.number().min(1).max(50), z.number().min(1).max(20)])
    .optional(),
  clearing: smokeClearingSchema.optional(),
})

/** Room conditions, spatial zones, day/night cycle, and walking-person agents (Phase 3). */
export const environmentSchema = z.object({
  temperatureC: z.number(),
  humidityPct: z.number().min(0).max(100),
  lightLux: z.number().min(0),
  soilMoisturePct: z.number().min(0).max(100).optional(),
  dayNight: dayNightSettingsSchema.optional(),
  zones: z.array(environmentZoneSchema).optional(),
  people: z.array(walkingPersonSchema).optional(),
  water: waterSettingsSchema.optional(),
  fire: fireSettingsSchema.optional(),
})

/** Source files (firmware, Pi scripts), keyed by path such as `uno-1/main.ino`. */
export const projectFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
})

/**
 * A custom part (step 3.9) embedded in the project so it opens on other PCs:
 * the whole `.cirkupart` package, base64-encoded. Only parts used in `parts` are kept.
 */
export const embeddedCustomPartSchema = z.object({
  partId: z.string().min(1).max(64),
  cirkupartBase64: z.string().min(1),
})

/** Dashboard grid width in columns (Network and Dashboard v1 D). */
export const DASHBOARD_COLUMNS = 12

export const dashboardWidgetTypeSchema = z.enum(['gauge', 'line_chart', 'switch', 'value_tile'])

/** One dashboard widget, placed on the grid in whole cells (x/w in columns, y/h in rows). */
export const dashboardWidgetSchema = z.object({
  id,
  type: dashboardWidgetTypeSchema,
  x: z
    .number()
    .int()
    .min(0)
    .max(DASHBOARD_COLUMNS - 1),
  y: z.number().int().min(0).max(1000),
  w: z.number().int().min(1).max(DASHBOARD_COLUMNS),
  h: z.number().int().min(1).max(50),
  title: z.string().max(100),
  /** MQTT topic the widget shows (for a switch: the topic it listens to for its state). */
  topic: z.string().max(256),
  /** JSON payloads: dotted path of the number to show, such as `temp` or `data.raw`. */
  field: z.string().max(128).optional(),
  unit: z.string().max(16).optional(),
  /** Gauge range. */
  min: z.number().optional(),
  max: z.number().optional(),
  /** Line chart time window in simulated seconds. */
  windowSec: z.number().positive().max(86400).optional(),
  /** Switch: messages sent when turned on / off. */
  onPayload: z.string().max(256).optional(),
  offPayload: z.string().max(256).optional(),
  /** Switch: topic it publishes to (its state topic `topic` is used when empty). */
  publishTopic: z.string().max(256).optional(),
})

export const dashboardSchema = z.object({
  widgets: z.array(dashboardWidgetSchema),
})

export const realNetRouteSchema = z.enum(['real', 'mock'])

/** One host rule of the real-network bridge (8.1). `host` may carry a port (`localhost:3000`). */
export const realNetHostSchema = z.object({
  host: z.string().min(1).max(253),
  route: realNetRouteSchema,
  /** Set by "Always for this project" (8.6). Cleared when someone else's project is opened. */
  allowed: z.boolean().optional(),
})

/**
 * Real-internet bridge settings (Phase 8, ADR-077). Off by default; when off every call goes to
 * the built-in broker and HTTP mock. Secret values are never stored here, only their names.
 */
export const realNetworkSchema = z.object({
  enabled: z.boolean(),
  /** Route for hosts that have no rule ("Everything else"). */
  defaultRoute: realNetRouteSchema,
  hosts: z.array(realNetHostSchema).max(200),
  /** Names of `{{NAME}}` secrets this project uses; values live in the OS keychain. */
  secretNames: z
    .array(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/))
    .max(50)
    .optional(),
})

export const sensorFieldSchema = z.enum([
  'temperatureC',
  'humidityPct',
  'lightLux',
  'soilMoisturePct',
  'gasPpm',
])

export const sensorCurveSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('dayNight'),
    min: z.number(),
    max: z.number(),
    peakHour: z.number().min(0).max(24).optional(),
  }),
  z.object({
    kind: z.literal('dryingSoil'),
    start: z.number(),
    ratePerHour: z.number().min(0),
    min: z.number().optional(),
  }),
  z.object({ kind: z.literal('noise'), base: z.number(), amount: z.number().min(0) }),
  z.object({
    kind: z.literal('steps'),
    steps: z.array(z.object({ atHour: z.number().min(0), value: z.number() })).max(200),
    loop: z.boolean().optional(),
  }),
])

/** A scripted curve driving one field of one sensor while running (Phase 8, 8.4). */
export const sensorCurveEntrySchema = z.object({
  partInstanceId: z.string().min(1).max(64),
  field: sensorFieldSchema,
  curve: sensorCurveSchema,
  /** Simulated seconds one curve day lasts: 86400, 3600, 600 or 60 in the UI. */
  dayLengthSec: z.number().positive().max(86400),
})

export const projectSchema = z.object({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  id,
  name: z.string().min(1).max(200),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  parts: z.array(partInstanceSchema),
  devices: z.array(deviceSchema),
  wires: z.array(wireSchema),
  scene: sceneSchema,
  environment: environmentSchema,
  files: z.array(projectFileSchema),
  customParts: z.array(embeddedCustomPartSchema).optional(),
  /** MQTT dashboard (Phase 5, step 5.6). Optional, so older files stay valid. */
  dashboard: dashboardSchema.optional(),
  /** Real-internet bridge (Phase 8, 8.1). Optional, so older files stay valid; absent = off. */
  realNetwork: realNetworkSchema.optional(),
  /** Sensor curves (Phase 8, 8.4). Optional, so older files stay valid. */
  sensorCurves: z.array(sensorCurveEntrySchema).max(200).optional(),
})

export type Transform = z.infer<typeof transformSchema>
export type PartInstance = z.infer<typeof partInstanceSchema>
export type PartMount = z.infer<typeof partMountSchema>
export type Device = z.infer<typeof deviceSchema>
export type PinRef = z.infer<typeof pinRefSchema>
export type WireStyle = z.infer<typeof wireStyleSchema>
export type WireEndType = z.infer<typeof wireEndTypeSchema>
export type WireBendCorner = z.infer<typeof wireBendCornerSchema>
export type Wire = z.infer<typeof wireSchema>
export type CameraPreset = z.infer<typeof cameraPresetSchema>
export type CameraState = z.infer<typeof cameraSchema>
export type ModelSourceFormat = z.infer<typeof modelSourceFormatSchema>
export type ModelUnitScale = z.infer<typeof modelUnitScaleSchema>
export type ModelRole = z.infer<typeof modelRoleSchema>
export type SurfaceMaterialKind = z.infer<typeof surfaceMaterialKindSchema>
export type ModelSurfaceAssignment = z.infer<typeof modelSurfaceAssignmentSchema>
export type ModelMountPoint = z.infer<typeof modelMountPointSchema>
export type ModelMovingPart = z.infer<typeof modelMovingPartSchema>
export type ModelColliderBox = z.infer<typeof modelColliderBoxSchema>
export type ModelSetup = z.infer<typeof modelSetupSchema>
export type SceneModel = z.infer<typeof sceneModelSchema>
export type SceneSettings = z.infer<typeof sceneSchema>
export type DayLengthPreset = z.infer<typeof dayLengthPresetSchema>
export type DayNightSettings = z.infer<typeof dayNightSettingsSchema>
export type EnvironmentZoneFields = z.infer<typeof environmentZoneFieldsSchema>
export type EnvironmentZoneShape = z.infer<typeof environmentZoneShapeSchema>
export type EnvironmentZoneRecord = z.infer<typeof environmentZoneSchema>
export type PersonSpeedPreset = z.infer<typeof personSpeedPresetSchema>
export type PersonLoopMode = z.infer<typeof personLoopModeSchema>
export type MovingObjectKind = z.infer<typeof movingObjectKindSchema>
export type MovingObjectWayBack = z.infer<typeof movingObjectWayBackSchema>
export type WalkingPersonRecord = z.infer<typeof walkingPersonSchema>
export type WaterEnd = z.infer<typeof waterEndSchema>
export type WaterTank = z.infer<typeof waterTankSchema>
export type PlantPot = z.infer<typeof plantPotSchema>
export type WaterTap = z.infer<typeof waterTapSchema>
export type WaterItem = z.infer<typeof waterItemSchema>
export type WaterItemKind = WaterItem['kind']
export type WaterHose = z.infer<typeof waterHoseSchema>
export type WaterLeak = z.infer<typeof waterLeakSchema>
export type WaterRain = z.infer<typeof waterRainSchema>
export type BurnMaterial = z.infer<typeof burnMaterialSchema>
export type Burn = z.infer<typeof burnSchema>
export type FireKind = z.infer<typeof fireKindSchema>
export type FireStart = z.infer<typeof fireStartSchema>
export type SmokeClearing = z.infer<typeof smokeClearingSchema>
export type FireItem = z.infer<typeof fireItemSchema>
export type FireSettings = z.infer<typeof fireSettingsSchema>
export type WaterSettings = z.infer<typeof waterSettingsSchema>
export type Environment = z.infer<typeof environmentSchema>
export type ProjectFile = z.infer<typeof projectFileSchema>
export type EmbeddedCustomPart = z.infer<typeof embeddedCustomPartSchema>
export type DashboardWidgetType = z.infer<typeof dashboardWidgetTypeSchema>
export type DashboardWidget = z.infer<typeof dashboardWidgetSchema>
export type Dashboard = z.infer<typeof dashboardSchema>
export type SensorFieldName = z.infer<typeof sensorFieldSchema>
export type SensorCurveRecord = z.infer<typeof sensorCurveSchema>
export type SensorCurveEntry = z.infer<typeof sensorCurveEntrySchema>
export type RealNetRoute = z.infer<typeof realNetRouteSchema>
export type RealNetHost = z.infer<typeof realNetHostSchema>
export type RealNetworkSettings = z.infer<typeof realNetworkSchema>
export type ProjectDocument = z.infer<typeof projectSchema>
