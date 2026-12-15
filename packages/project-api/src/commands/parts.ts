import { z } from 'zod'
import {
  IDENTITY_TRANSFORM,
  deviceSchema,
  partInstanceSchema,
  transformSchema,
  wireSchema,
  type PartInstance,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

function findPart(project: ProjectDocument, id: string): PartInstance {
  const part = project.parts.find((p) => p.id === id)
  if (!part) throw new CommandError(`No part with id "${id}".`)
  return part
}

function replacePart(project: ProjectDocument, part: PartInstance): ProjectDocument {
  return { ...project, parts: project.parts.map((p) => (p.id === part.id ? part : p)) }
}

export const addPart = defineCommand({
  name: 'add_part',
  description:
    'Place a part from the library in the scene. partId is a library id such as "uno" or "led_5mm"; id must be new and unique in the project.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1).max(64),
    partId: z.string().min(1),
    name: z.string().min(1).max(100),
    transform: transformSchema.optional(),
  }),
  execute(project, input) {
    if (project.parts.some((p) => p.id === input.id)) {
      throw new CommandError(`A part with id "${input.id}" already exists.`)
    }
    const part: PartInstance = {
      id: input.id,
      partId: input.partId,
      name: input.name,
      transform: input.transform ?? IDENTITY_TRANSFORM,
      properties: {},
      pinLabels: {},
    }
    return {
      project: { ...project, parts: [...project.parts, part] },
      output: { part },
      inverse: { name: 'remove_part', input: { id: part.id } },
    }
  },
})

/** Internal: puts back a removed part with its wires and device. Used as the inverse of remove_part. */
export const restorePart = defineCommand({
  name: 'restore_part',
  description: 'Put back a removed part together with its wires and device (used by undo).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    part: partInstanceSchema,
    index: z.number().int().min(0),
    wires: z.array(wireSchema),
    device: deviceSchema.nullable(),
  }),
  execute(project, { part, index, wires, device }) {
    if (project.parts.some((p) => p.id === part.id)) {
      throw new CommandError(`A part with id "${part.id}" already exists.`)
    }
    const parts = [...project.parts]
    parts.splice(Math.min(index, parts.length), 0, part)
    return {
      project: {
        ...project,
        parts,
        wires: [...project.wires, ...wires],
        devices: device ? [...project.devices, device] : project.devices,
      },
      output: { part },
      inverse: { name: 'remove_part', input: { id: part.id } },
    }
  },
})

export const removePart = defineCommand({
  name: 'remove_part',
  description: 'Delete a placed part. Its wires and its device (firmware link) are removed too.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1) }),
  execute(project, { id }) {
    const part = findPart(project, id)
    const index = project.parts.indexOf(part)
    const touches = (w: { from: { partInstanceId: string }; to: { partInstanceId: string } }) =>
      w.from.partInstanceId === id || w.to.partInstanceId === id
    const wires = project.wires.filter(touches)
    const device = project.devices.find((d) => d.partInstanceId === id) ?? null
    return {
      project: {
        ...project,
        parts: project.parts.filter((p) => p.id !== id),
        wires: project.wires.filter((w) => !touches(w)),
        devices: project.devices.filter((d) => d.partInstanceId !== id),
      },
      output: { removedWires: wires.length },
      inverse: { name: 'restore_part', input: { part, index, wires, device } },
    }
  },
})

export const movePart = defineCommand({
  name: 'move_part',
  description: 'Set the position (metres), rotation (quaternion x,y,z,w) and scale of a part.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), transform: transformSchema }),
  execute(project, { id, transform }) {
    const part = findPart(project, id)
    return {
      project: replacePart(project, { ...part, transform }),
      output: { transform },
      inverse: { name: 'move_part', input: { id, transform: part.transform } },
    }
  },
})

export const renamePart = defineCommand({
  name: 'rename_part',
  description: 'Change the display name of a placed part.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), name: z.string().min(1).max(100) }),
  execute(project, { id, name }) {
    const part = findPart(project, id)
    return {
      project: replacePart(project, { ...part, name }),
      output: { name },
      inverse: { name: 'rename_part', input: { id, name: part.name } },
    }
  },
})

export const setPartProperty = defineCommand({
  name: 'set_part_property',
  description:
    'Override one property of a placed part, such as color or resistance. value null removes the override.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), key: z.string().min(1), value: z.unknown() }),
  execute(project, { id, key, value }) {
    const part = findPart(project, id)
    const had = Object.hasOwn(part.properties, key)
    const properties = { ...part.properties }
    if (value === null || value === undefined) delete properties[key]
    else properties[key] = value
    return {
      project: replacePart(project, { ...part, properties }),
      output: { key, value },
      inverse: {
        name: 'set_part_property',
        input: { id, key, value: had ? part.properties[key] : null },
      },
    }
  },
})

export const setPinLabel = defineCommand({
  name: 'set_pin_label',
  description: 'Give a pin of a placed part a custom label. An empty label removes it.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), pinId: z.string().min(1), label: z.string().max(40) }),
  execute(project, { id, pinId, label }) {
    const part = findPart(project, id)
    const pinLabels = { ...part.pinLabels }
    if (label) pinLabels[pinId] = label
    else delete pinLabels[pinId]
    return {
      project: replacePart(project, { ...part, pinLabels }),
      output: { pinId, label },
      inverse: { name: 'set_pin_label', input: { id, pinId, label: part.pinLabels[pinId] ?? '' } },
    }
  },
})

export const DUPLICATE_OFFSET_M = 0.02

export const duplicatePart = defineCommand({
  name: 'duplicate_part',
  description:
    'Duplicate a placed part with its overridden properties and pin labels, offset 2 cm to the side by default.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    sourceId: z.string().min(1),
    newId: z.string().min(1).max(64),
    name: z.string().min(1).max(100),
    transform: transformSchema.optional(),
  }),
  execute(project, { sourceId, newId, name, transform }) {
    const source = findPart(project, sourceId)
    if (project.parts.some((p) => p.id === newId)) {
      throw new CommandError(`A part with id "${newId}" already exists.`)
    }
    const nextTransform = transform ?? {
      position: [
        Math.round((source.transform.position[0] + DUPLICATE_OFFSET_M) * 1_000_000) / 1_000_000,
        source.transform.position[1],
        source.transform.position[2],
      ] as [number, number, number],
      rotation: [...source.transform.rotation] as [number, number, number, number],
      scale: source.transform.scale,
    }
    const copy: PartInstance = {
      id: newId,
      partId: source.partId,
      name,
      transform: nextTransform,
      properties: JSON.parse(JSON.stringify(source.properties)) as Record<string, unknown>,
      pinLabels: { ...source.pinLabels },
    }
    return {
      project: { ...project, parts: [...project.parts, copy] },
      output: { part: copy },
      inverse: { name: 'remove_part', input: { id: copy.id } },
    }
  },
})
