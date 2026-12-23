import { z } from 'zod'
import {
  burnSchema,
  modelRoleSchema,
  modelSetupSchema,
  modelUnitScaleSchema,
  sceneModelSchema,
  transformSchema,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

const idSchema = z.string().min(1).max(64)
const vec3Schema = z.tuple([z.number(), z.number(), z.number()])

export const addModel = defineCommand({
  name: 'add_model',
  description: 'Add an imported 3D room or object model to the scene.',
  group: 'build',
  mutates: true,
  costly: false,
  input: sceneModelSchema,
  execute(project, model) {
    const models = project.scene.models ?? []
    if (models.some((m) => m.id === model.id)) {
      throw new CommandError(`Model "${model.id}" already exists.`)
    }
    return {
      project: {
        ...project,
        scene: {
          ...project.scene,
          models: [...models, model],
        },
      },
      output: { id: model.id },
      inverse: { name: 'remove_model', input: { id: model.id } },
    }
  },
})

export const updateModel = defineCommand({
  name: 'update_model',
  description:
    'Update an imported 3D model transform, lock/visibility, role, whether it can burn, or Model Setup data.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: idSchema,
    name: z.string().min(1).max(100).optional(),
    transform: transformSchema.optional(),
    orientationDeg: vec3Schema.optional(),
    locked: z.boolean().optional(),
    visible: z.boolean().optional(),
    role: modelRoleSchema.optional(),
    unitScale: modelUnitScaleSchema.optional(),
    sizeM: vec3Schema.optional(),
    glbBase64: z.string().min(1).optional(),
    setup: modelSetupSchema.nullable().optional(),
    burn: burnSchema
      .nullable()
      .optional()
      .describe('Lets fire spread to an obstacle or prop; null = it cannot burn.'),
  }),
  execute(project, patch) {
    const models = project.scene.models ?? []
    const existing = models.find((m) => m.id === patch.id)
    if (!existing) {
      throw new CommandError(`Model "${patch.id}" does not exist.`)
    }

    const updated = {
      ...existing,
      name: patch.name ?? existing.name,
      transform: patch.transform ?? existing.transform,
      orientationDeg: patch.orientationDeg ?? existing.orientationDeg,
      locked: patch.locked ?? existing.locked,
      visible: patch.visible ?? existing.visible,
      role: patch.role ?? existing.role,
      unitScale: patch.unitScale ?? existing.unitScale,
      sizeM: patch.sizeM ?? existing.sizeM,
      glbBase64: patch.glbBase64 ?? existing.glbBase64,
    }
    if (patch.setup === null) {
      delete updated.setup
    } else if (patch.setup !== undefined) {
      updated.setup = patch.setup
    }
    if (patch.burn === null) delete updated.burn
    else if (patch.burn) updated.burn = patch.burn

    return {
      project: {
        ...project,
        scene: {
          ...project.scene,
          models: models.map((m) => (m.id === patch.id ? updated : m)),
        },
      },
      output: { model: updated },
      inverse: {
        name: 'update_model',
        input: {
          id: existing.id,
          name: existing.name,
          transform: existing.transform,
          orientationDeg: existing.orientationDeg,
          locked: existing.locked,
          visible: existing.visible,
          role: existing.role,
          unitScale: existing.unitScale,
          sizeM: existing.sizeM,
          glbBase64: existing.glbBase64,
          setup: existing.setup ?? null,
          burn: existing.burn ?? null,
        },
      },
    }
  },
})

export const removeModel = defineCommand({
  name: 'remove_model',
  description: 'Remove an imported 3D model from the scene.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    const models = project.scene.models ?? []
    const existing = models.find((m) => m.id === id)
    if (!existing) {
      throw new CommandError(`Model "${id}" does not exist.`)
    }
    return {
      project: {
        ...project,
        scene: {
          ...project.scene,
          models: models.filter((m) => m.id !== id),
        },
      },
      output: { id },
      inverse: { name: 'add_model', input: existing },
    }
  },
})
