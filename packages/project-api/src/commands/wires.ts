import { z } from 'zod'
import { wireSchema, type PinRef, type ProjectDocument } from '@cirku/project-format'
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
