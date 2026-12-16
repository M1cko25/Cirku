import { z } from 'zod'
import {
  dayNightSettingsSchema,
  environmentZoneFieldsSchema,
  environmentZoneSchema,
  environmentZoneShapeSchema,
  personLoopModeSchema,
  personSpeedPresetSchema,
  walkingPersonSchema,
  type Environment,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

const idSchema = z.string().min(1).max(64)
const vec3Schema = z.tuple([z.number(), z.number(), z.number()])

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

export const addPerson = defineCommand({
  name: 'add_person',
  description: 'Add a walking-person agent to the 3D world.',
  group: 'build',
  mutates: true,
  costly: false,
  input: walkingPersonSchema,
  execute(project, person) {
    const people = project.environment.people ?? []
    if (people.some((p) => p.id === person.id)) {
      throw new CommandError(`Person "${person.id}" already exists.`)
    }
    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          people: [...people, person],
        },
      },
      output: { id: person.id },
      inverse: { name: 'remove_person', input: { id: person.id } },
    }
  },
})

export const updatePerson = defineCommand({
  name: 'update_person',
  description: 'Update a walking-person agent name, waypoints, speed, loop mode, or visibility.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: idSchema,
    name: z.string().min(1).max(100).optional(),
    waypoints: z.array(vec3Schema).min(1).optional(),
    speedPreset: personSpeedPresetSchema.optional(),
    speedMps: z.number().min(0).optional(),
    loopMode: personLoopModeSchema.optional(),
    paused: z.boolean().optional(),
    visible: z.boolean().optional(),
  }),
  execute(project, patch) {
    const people = project.environment.people ?? []
    const existing = people.find((p) => p.id === patch.id)
    if (!existing) {
      throw new CommandError(`Person "${patch.id}" does not exist.`)
    }
    const updated = {
      ...existing,
      name: patch.name ?? existing.name,
      waypoints: patch.waypoints
        ? patch.waypoints.map((w): [number, number, number] => [w[0], w[1], w[2]])
        : existing.waypoints,
      speedPreset: patch.speedPreset ?? existing.speedPreset,
      speedMps: patch.speedMps ?? existing.speedMps,
      loopMode: patch.loopMode ?? existing.loopMode,
      paused: patch.paused ?? existing.paused,
      visible: patch.visible ?? existing.visible,
    }
    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          people: people.map((p) => (p.id === patch.id ? updated : p)),
        },
      },
      output: { person: updated },
      inverse: {
        name: 'update_person',
        input: {
          id: existing.id,
          name: existing.name,
          waypoints: existing.waypoints.map((w): [number, number, number] => [w[0], w[1], w[2]]),
          speedPreset: existing.speedPreset,
          speedMps: existing.speedMps,
          loopMode: existing.loopMode,
          paused: existing.paused,
          visible: existing.visible,
        },
      },
    }
  },
})

export const removePerson = defineCommand({
  name: 'remove_person',
  description: 'Remove a walking-person agent from the 3D world.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    const people = project.environment.people ?? []
    const existing = people.find((p) => p.id === id)
    if (!existing) {
      throw new CommandError(`Person "${id}" does not exist.`)
    }
    return {
      project: {
        ...project,
        environment: {
          ...project.environment,
          people: people.filter((p) => p.id !== id),
        },
      },
      output: { id },
      inverse: { name: 'add_person', input: existing },
    }
  },
})
