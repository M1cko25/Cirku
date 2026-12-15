import { z } from 'zod'

/** Bump when the document shape changes, and add a migration in migrations.ts. */
export const PROJECT_SCHEMA_VERSION = 1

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
})

export const cameraPresetSchema = z.enum(['orbit', 'top', 'front'])

export const cameraSchema = z.object({
  preset: cameraPresetSchema,
  position: vec3,
  target: vec3,
})

export const sceneSchema = z.object({
  camera: cameraSchema,
  gridSnapM: z.number().positive(),
})

/** Room conditions. A stub until Phase 3 adds zones, fields and agents. */
export const environmentSchema = z.object({
  temperatureC: z.number(),
  humidityPct: z.number().min(0).max(100),
  lightLux: z.number().min(0),
})

/** Source files (firmware, Pi scripts), keyed by path such as `uno-1/main.ino`. */
export const projectFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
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
})

export type Transform = z.infer<typeof transformSchema>
export type PartInstance = z.infer<typeof partInstanceSchema>
export type Device = z.infer<typeof deviceSchema>
export type PinRef = z.infer<typeof pinRefSchema>
export type WireStyle = z.infer<typeof wireStyleSchema>
export type Wire = z.infer<typeof wireSchema>
export type CameraPreset = z.infer<typeof cameraPresetSchema>
export type CameraState = z.infer<typeof cameraSchema>
export type SceneSettings = z.infer<typeof sceneSchema>
export type Environment = z.infer<typeof environmentSchema>
export type ProjectFile = z.infer<typeof projectFileSchema>
export type ProjectDocument = z.infer<typeof projectSchema>
