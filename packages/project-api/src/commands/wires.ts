import { z } from 'zod'
import { isBreadboardPartId } from '@cirku/parts/breadboard'
import {
  wireBendCornerSchema,
  wireEndTypeSchema,
  wireSchema,
  wireStyleSchema,
  type PartInstance,
  type PinRef,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'
import { getPinOccupancyMap, makePinRefKey, WIRE_OCCUPIED_TOOLTIP } from '../occupancy'

function checkPin(project: ProjectDocument, pin: PinRef): PartInstance {
  const part = project.parts.find((p) => p.id === pin.partInstanceId)
  if (!part) {
    throw new CommandError(`No part with id "${pin.partInstanceId}".`)
  }
  return part
}

export const addWire = defineCommand({
  name: 'add_wire',
  description:
    'Connect two pins with a wire. from/to name a placed part id and a pin id from its part definition. Each pin or breadboard hole accepts only one wire end (and cannot already hold a part leg).',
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
    const fromPart = checkPin(project, wire.from)
    const toPart = checkPin(project, wire.to)

    if (wire.from.partInstanceId === wire.to.partInstanceId && wire.from.pinId === wire.to.pinId) {
      throw new CommandError(`Cannot connect "${fromPart.name} ${wire.from.pinId}" to itself.`)
    }

    const occupancy = getPinOccupancyMap(project)
    for (const [part, pin] of [
      [fromPart, wire.from],
      [toPart, wire.to],
    ] as const) {
      const existing = occupancy.get(makePinRefKey(pin))
      if (existing && existing.length > 0) {
        const hasPartLeg = existing.some((o) => o.kind === 'part_leg')
        const targetLabel = isBreadboardPartId(part.partId)
          ? `${part.name} hole "${pin.pinId}"`
          : `${part.name} pin "${pin.pinId}"`
        const reason = hasPartLeg ? 'occupied by a part leg' : 'already connected to a wire'
        throw new CommandError(`${targetLabel} is ${reason}. ${WIRE_OCCUPIED_TOOLTIP}.`)
      }
    }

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
    'Update visual properties or label of an existing wire (color, style, netName, bends, bends3d, endA, endB, bendCorner). bendCorner sets which way a bent wire turns: x first, z first or auto (null = auto).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1),
    color: wireSchema.shape.color.optional(),
    style: wireStyleSchema.nullable().optional(),
    endA: wireEndTypeSchema.nullable().optional(),
    endB: wireEndTypeSchema.nullable().optional(),
    bendCorner: wireBendCornerSchema.nullable().optional(),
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
    for (const key of ['endA', 'endB'] as const) {
      const v = patch[key]
      if (v === undefined) continue
      if (v === null) delete next[key]
      else next[key] = v
    }
    if (patch.bendCorner !== undefined) {
      if (patch.bendCorner === null || patch.bendCorner === 'auto') delete next.bendCorner
      else next.bendCorner = patch.bendCorner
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
    if (patch.endA !== undefined) inverseInput.endA = existing.endA ?? null
    if (patch.endB !== undefined) inverseInput.endB = existing.endB ?? null
    if (patch.bendCorner !== undefined) inverseInput.bendCorner = existing.bendCorner ?? null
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
