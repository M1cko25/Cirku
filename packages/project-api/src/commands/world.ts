import { z } from 'zod'
import {
  createMovingObject,
  dayNightSettingsSchema,
  environmentZoneFieldsSchema,
  environmentZoneSchema,
  environmentZoneShapeSchema,
  MAX_MOVING_OBJECT_SPEED_MPS,
  movingModelIds,
  MOVING_OBJECT_KINDS,
  movingObjectKindSchema,
  movingObjectWayBackSchema,
  personLoopModeSchema,
  personSpeedPresetSchema,
  walkingPersonSchema,
  type Environment,
  type ProjectDocument,
  type WalkingPersonRecord,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

const idSchema = z.string().min(1).max(64)
const vec3Schema = z.tuple([z.number(), z.number(), z.number()])

/** Drops the keys whose value is undefined, so they don't overwrite defaults in a spread. */
function definedOnly<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>
  }
}

export const updateEnvironment = defineCommand({
  name: 'update_environment',
  description: 'Update global ambient environment fields and/or day/night cycle settings.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    temperatureC: z.number().optional(),
    humidityPct: z.number().min(0).max(100).optional(),
    lightLux: z.number().min(0).optional(),
    soilMoisturePct: z.number().min(0).max(100).nullable().optional(),
    dayNight: dayNightSettingsSchema.nullable().optional(),
  }),
  execute(project, patch) {
    const prev = project.environment
    const next: Environment = {
      ...prev,
      temperatureC: patch.temperatureC ?? prev.temperatureC,
      humidityPct: patch.humidityPct ?? prev.humidityPct,
      lightLux: patch.lightLux ?? prev.lightLux,
    }
    if (patch.soilMoisturePct === null) {
      delete next.soilMoisturePct
    } else if (patch.soilMoisturePct !== undefined) {
      next.soilMoisturePct = patch.soilMoisturePct
    }
    if (patch.dayNight === null) {
      delete next.dayNight
    } else if (patch.dayNight !== undefined) {
      next.dayNight = { ...patch.dayNight }
    }

    return {
      project: { ...project, environment: next },
      output: { environment: next },
      inverse: {
        name: 'update_environment',
        input: {
          temperatureC: prev.temperatureC,
          humidityPct: prev.humidityPct,
          lightLux: prev.lightLux,
          soilMoisturePct: prev.soilMoisturePct ?? null,
          dayNight: prev.dayNight ? { ...prev.dayNight } : null,
        },
      },
    }
  },
})

export const addZone = defineCommand({
  name: 'add_zone',
  description: 'Add a spatial environment zone.',
  group: 'build',
  mutates: true,
  costly: false,
  input: environmentZoneSchema,
  execute(project, zone) {
    const zones = project.environment.zones ?? []
    if (zones.some((z) => z.id === zone.id)) {
      throw new CommandError(`Zone "${zone.id}" already exists.`)
    }
    const nextZones = [...zones, zone]
    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          zones: nextZones,
        },
      },
      output: { id: zone.id },
      inverse: { name: 'remove_zone', input: { id: zone.id } },
    }
  },
})

export const updateZone = defineCommand({
  name: 'update_zone',
  description: 'Update an environment zone name, shape, field overrides, or enabled state.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: idSchema,
    name: z.string().min(1).max(100).optional(),
    shape: environmentZoneShapeSchema.optional(),
    fields: environmentZoneFieldsSchema.optional(),
    replaceFields: z.boolean().optional(),
    priority: z.number().int().optional(),
    blendRadiusM: z.number().min(0).optional(),
    enabled: z.boolean().optional(),
  }),
  execute(project, patch) {
    const zones = project.environment.zones ?? []
    const existing = zones.find((z) => z.id === patch.id)
    if (!existing) {
      throw new CommandError(`Zone "${patch.id}" does not exist.`)
    }

    const nextFields = patch.fields
      ? patch.replaceFields
        ? { ...patch.fields }
        : { ...existing.fields, ...patch.fields }
      : existing.fields

    const updated = {
      ...existing,
      name: patch.name ?? existing.name,
      shape: patch.shape ?? existing.shape,
      fields: nextFields,
      priority: patch.priority !== undefined ? patch.priority : existing.priority,
      blendRadiusM: patch.blendRadiusM !== undefined ? patch.blendRadiusM : existing.blendRadiusM,
      enabled: patch.enabled !== undefined ? patch.enabled : existing.enabled,
    }

    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          zones: zones.map((z) => (z.id === patch.id ? updated : z)),
        },
      },
      output: { zone: updated },
      inverse: {
        name: 'update_zone',
        input: {
          id: existing.id,
          name: existing.name,
          shape: existing.shape,
          fields: { ...existing.fields },
          replaceFields: true,
          priority: existing.priority,
          blendRadiusM: existing.blendRadiusM,
          enabled: existing.enabled,
        },
      },
    }
  },
})

export const removeZone = defineCommand({
  name: 'remove_zone',
  description: 'Remove an environment zone.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    const zones = project.environment.zones ?? []
    const existing = zones.find((z) => z.id === id)
    if (!existing) {
      throw new CommandError(`Zone "${id}" does not exist.`)
    }
    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          zones: zones.filter((z) => z.id !== id),
        },
      },
      output: { id },
      inverse: { name: 'add_zone', input: existing },
    }
  },
})

const optionalLook = {
  kind: movingObjectKindSchema
    .optional()
    .describe('person, car, ball, or model (an imported 3D file, needs modelId).'),
  sizeM: z
    .number()
    .min(0.01)
    .max(20)
    .optional()
    .describe('Metres. Person: height. Car: length. Ball: diameter. Model: longest side.'),
  warm: z
    .boolean()
    .optional()
    .describe('Gives off heat, so PIR sensors see it move. On for person and car.'),
  wayBack: movingObjectWayBackSchema
    .optional()
    .describe('Back-and-forth paths of cars and models: turn around, or reverse back.'),
  modelId: idSchema.optional().describe('Id from add_model, for kind "model".'),
}

function findMovingObject(project: ProjectDocument, id: string): WalkingPersonRecord {
  const existing = (project.environment.people ?? []).find((p) => p.id === id)
  if (!existing) throw new CommandError(`Moving object "${id}" does not exist.`)
  return existing
}

function checkModel(project: ProjectDocument, record: WalkingPersonRecord): void {
  if (record.kind !== 'model') return
  if (!record.modelId) throw new CommandError('A moving object of kind "model" needs a modelId.')
  if (!(project.scene.models ?? []).some((m) => m.id === record.modelId)) {
    throw new CommandError(`Model "${record.modelId}" does not exist.`)
  }
}

function withPeople(project: ProjectDocument, people: WalkingPersonRecord[]): ProjectDocument {
  return { ...project, environment: { ...project.environment, people } }
}

function insertMovingObject(project: ProjectDocument, record: WalkingPersonRecord) {
  const people = project.environment.people ?? []
  if (people.some((p) => p.id === record.id)) {
    throw new CommandError(`Moving object "${record.id}" already exists.`)
  }
  checkModel(project, record)
  return {
    project: withPeople(project, [...people, record]),
    output: { id: record.id },
  }
}

export const addPerson = defineCommand({
  name: 'add_person',
  description:
    'Add a walking person to the 3D world. For cars, balls and own 3D files use add_moving_object.',
  group: 'build',
  mutates: true,
  costly: false,
  input: walkingPersonSchema,
  execute(project, person) {
    return {
      ...insertMovingObject(project, person),
      inverse: { name: 'remove_person', input: { id: person.id } },
    }
  },
})

export const addMovingObject = defineCommand({
  name: 'add_moving_object',
  description:
    'Add something that moves along a path while the simulation runs: a person, car, ball, or an imported 3D file. HC-SR04, IR obstacle sensors and cameras see all of them; PIR sensors see only warm ones that move. Only `kind` is needed; the rest gets sensible defaults.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    ...optionalLook,
    kind: movingObjectKindSchema,
    id: idSchema.optional(),
    name: z.string().min(1).max(100).optional(),
    waypoints: z
      .array(vec3Schema)
      .min(1)
      .optional()
      .describe('Path of the middle of the object on the floor, metres. One point = stands still.'),
    speedMps: z.number().min(0).max(MAX_MOVING_OBJECT_SPEED_MPS).optional(),
    loopMode: personLoopModeSchema.optional(),
    paused: z.boolean().optional(),
    visible: z.boolean().optional(),
  }),
  execute(project, input) {
    const existing = project.environment.people ?? []
    let id = input.id
    for (let n = 1; !id; n++) {
      const candidate = `${input.kind}-${n}`
      if (!existing.some((p) => p.id === candidate)) id = candidate
    }
    const model =
      input.kind === 'model'
        ? (project.scene.models ?? []).find((m) => m.id === input.modelId)
        : undefined
    const record: WalkingPersonRecord = {
      ...createMovingObject({ id, kind: input.kind, existing, name: input.name, model }),
      ...definedOnly({
        waypoints: input.waypoints,
        speedMps: input.speedMps,
        loopMode: input.loopMode,
        paused: input.paused,
        visible: input.visible,
        sizeM: input.sizeM,
        warm: input.warm,
        wayBack: input.wayBack,
        modelId: input.modelId,
      }),
    }
    return {
      ...insertMovingObject(project, record),
      inverse: { name: 'remove_person', input: { id } },
    }
  },
})

const patchInput = z.object({
  id: idSchema,
  name: z.string().min(1).max(100).optional(),
  waypoints: z.array(vec3Schema).min(1).optional(),
  speedPreset: personSpeedPresetSchema.optional(),
  speedMps: z.number().min(0).optional(),
  loopMode: personLoopModeSchema.optional(),
  paused: z.boolean().optional(),
  visible: z.boolean().optional(),
  kind: optionalLook.kind.nullable(),
  sizeM: optionalLook.sizeM.nullable(),
  warm: optionalLook.warm.nullable(),
  wayBack: optionalLook.wayBack.nullable(),
  modelId: optionalLook.modelId.nullable(),
})

function patchMovingObject(project: ProjectDocument, { id, ...patch }: z.infer<typeof patchInput>) {
  const existing = findMovingObject(project, id)
  const updated: WalkingPersonRecord = { ...existing }
  if (patch.kind && patch.kind !== (existing.kind ?? 'person')) {
    // A new look starts from that kind's own size, speed and heat; name and path stay.
    const info = MOVING_OBJECT_KINDS[patch.kind]
    updated.speedPreset = info.defaultSpeed
    updated.speedMps = info.speeds[info.defaultSpeed].mps
    delete updated.sizeM
    delete updated.warm
    delete updated.wayBack
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (value === null) delete (updated as Record<string, unknown>)[key]
    else (updated as Record<string, unknown>)[key] = value
  }
  checkModel(project, updated)
  return {
    project: withPeople(
      project,
      (project.environment.people ?? []).map((p) => (p.id === id ? updated : p)),
    ),
    output: { person: updated },
    inverse: {
      name: 'update_person',
      input: {
        ...existing,
        kind: existing.kind ?? null,
        sizeM: existing.sizeM ?? null,
        warm: existing.warm ?? null,
        wayBack: existing.wayBack ?? null,
        modelId: existing.modelId ?? null,
      },
    },
  }
}

export const updatePerson = defineCommand({
  name: 'update_person',
  description: 'Update a walking person: name, waypoints, speed, loop mode, or visibility.',
  group: 'build',
  mutates: true,
  costly: false,
  input: patchInput,
  execute: patchMovingObject,
})

export const updateMovingObject = defineCommand({
  name: 'update_moving_object',
  description:
    'Update a moving object: name, path (waypoints), speed, loop mode, size, heat, way back, pause or visibility. Changing `kind` keeps the name and path and takes the defaults of the new kind. Works for people too.',
  group: 'build',
  mutates: true,
  costly: false,
  input: patchInput,
  execute(project, patch) {
    const { output, ...rest } = patchMovingObject(project, patch)
    return { ...rest, output: { movingObject: output.person } }
  },
})

function deleteMovingObject(project: ProjectDocument, id: string) {
  const existing = findMovingObject(project, id)
  const people = (project.environment.people ?? []).filter((p) => p.id !== id)
  const models = project.scene.models ?? []
  // The imported file of the object goes with it, unless another object still uses it.
  const model = existing.modelId
    ? models.find((m) => m.id === existing.modelId && !movingModelIds(people).has(m.id))
    : undefined
  const next = withPeople(project, people)
  if (!model) {
    return { project: next, output: { id }, inverse: { name: 'add_person', input: existing } }
  }
  return {
    project: {
      ...next,
      scene: { ...next.scene, models: models.filter((m) => m.id !== model.id) },
    },
    output: { id },
    inverse: {
      name: 'batch',
      input: {
        steps: [
          { name: 'add_model', input: model },
          { name: 'add_person', input: existing },
        ],
      },
    },
  }
}

export const removePerson = defineCommand({
  name: 'remove_person',
  description: 'Remove a walking person from the 3D world.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  // Never touches an imported file: this is also what undoes adding a moving object.
  execute(project, { id }) {
    const existing = findMovingObject(project, id)
    return {
      project: withPeople(
        project,
        (project.environment.people ?? []).filter((p) => p.id !== id),
      ),
      output: { id },
      inverse: { name: 'add_person', input: existing },
    }
  },
})

export const removeMovingObject = defineCommand({
  name: 'remove_moving_object',
  description:
    'Remove a moving object (person, car, ball or own 3D file) from the 3D world, with its imported file.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute: (project, { id }) => deleteMovingObject(project, id),
})
