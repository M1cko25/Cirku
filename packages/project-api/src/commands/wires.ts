import { z } from 'zod'
import {
  wireSchema,
  wireStyleSchema,
  type PinRef,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

function checkPin(project: ProjectDocument, pin: PinRef): void {
  if (!project.parts.some((p) => p.id === pin.partInstanceId)) {
    throw new CommandError(`No part with id "${pin.partInstanceId}".`)
  }
}

export const addWire = defineCommand({
  name: 'add_wire',
  description:
    'Connect two pins with a wire. from/to name a placed part id and a pin id from its part definition.',
  group: 'build',
  mutates: true,
  costly: false,
  input: wireSchema.extend({
    color: wireSchema.shape.color.default('#e5484d'),
    bends: wireSchema.shape.bends.default([]),
  }),
  execute(project, wire) {
    if (project.wires.some((w) => w.id === wire.id)) {
      throw new CommandError(`A wire with id "${wire.id}" already exists.`)
    }
    checkPin(project, wire.from)
    checkPin(project, wire.to)
    return {
      project: { ...project, wires: [...project.wires, wire] },
      output: { wire },
      inverse: { name: 'remove_wire', input: { id: wire.id } },
    }
  },
})

export const updateWire = defineCommand({
  name: 'update_wire',
  description:
    'Update visual properties or label of an existing wire (color, style, netName, bends, bends3d).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1),
    color: wireSchema.shape.color.optional(),
    style: wireStyleSchema.nullable().optional(),
    netName: z.string().max(64).nullable().optional(),
    bends: wireSchema.shape.bends.optional(),
    bends3d: z
      .array(z.tuple([z.number(), z.number(), z.number()]))
      .nullable()
      .optional(),
  }),
  execute(project, patch) {
    const existing = project.wires.find((w) => w.id === patch.id)
    if (!existing) throw new CommandError(`No wire with id "${patch.id}".`)

    const next = { ...existing }
    if (patch.color !== undefined) next.color = patch.color
    if (patch.style !== undefined) {
      if (patch.style === null) delete next.style
      else next.style = patch.style
    }
    if (patch.netName !== undefined) {
      if (patch.netName === null || patch.netName.trim() === '') delete next.netName
      else next.netName = patch.netName.trim()
    }
    if (patch.bends !== undefined) next.bends = patch.bends
    if (patch.bends3d !== undefined) {
      if (patch.bends3d === null) delete next.bends3d
      else next.bends3d = patch.bends3d
    }

    const inverseInput: Record<string, unknown> = { id: existing.id }
    if (patch.color !== undefined) inverseInput.color = existing.color
    if (patch.style !== undefined) inverseInput.style = existing.style ?? null
    if (patch.netName !== undefined) inverseInput.netName = existing.netName ?? null
    if (patch.bends !== undefined) inverseInput.bends = existing.bends
    if (patch.bends3d !== undefined) inverseInput.bends3d = existing.bends3d ?? null

    return {
      project: {
        ...project,
        wires: project.wires.map((w) => (w.id === existing.id ? next : w)),
      },
      output: { wire: next },
      inverse: { name: 'update_wire', input: inverseInput },
    }
  },
})

export const removeWire = defineCommand({
  name: 'remove_wire',
  description: 'Delete a wire.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1) }),
  execute(project, { id }) {
    const wire = project.wires.find((w) => w.id === id)
    if (!wire) throw new CommandError(`No wire with id "${id}".`)
    return {
      project: { ...project, wires: project.wires.filter((w) => w.id !== id) },
      output: {},
      inverse: { name: 'add_wire', input: wire },
    }
  },
})
