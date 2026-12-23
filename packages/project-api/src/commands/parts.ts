import { z } from 'zod'
import { freeRfidUid, partCatalog, RFID_CARD_PART_IDS } from '@cirku/parts'
import {
  findMountOffer,
  mountedDescendants,
  mountedTransform,
  retargetMounted,
  type MountOffer,
} from '@cirku/parts/mounting'
import {
  IDENTITY_TRANSFORM,
  deviceSchema,
  partInstanceSchema,
  pruneHoses,
  partMountSchema,
  transformSchema,
  waterHoseSchema,
  wireSchema,
  type PartInstance,
  type PartMount,
  type ProjectDocument,
  type Transform,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

function findPart(project: ProjectDocument, id: string): PartInstance {
  const part = project.parts.find((p) => p.id === id)
  if (!part) throw new CommandError(`No part with id "${id}".`)
  return part
}

/** Properties of a new RFID card: a UID of its own, so a sketch can tell the cards apart. */
function cardProperties(
  project: ProjectDocument,
  partId: string,
  id: string,
  properties: Record<string, unknown>,
): Record<string, unknown> {
  if (!RFID_CARD_PART_IDS.has(partId)) return properties
  const uidOf = (p: { partId: string; properties: Record<string, unknown> }) =>
    p.properties.uid ?? partCatalog.get(p.partId)?.properties?.uid
  const wanted = uidOf({ partId, properties })
  const taken = project.parts.filter((p) => RFID_CARD_PART_IDS.has(p.partId)).map(uidOf)
  const uid = freeRfidUid(wanted, taken, id)
  return uid === wanted ? properties : { ...properties, uid }
}

function sameTransform(a: Transform, b: Transform): boolean {
  return (
    a.scale === b.scale &&
    a.position.every((v, i) => Math.abs(v - b.position[i]!) < 1e-7) &&
    a.rotation.every((v, i) => Math.abs(v - b.rotation[i]!) < 1e-7)
  )
}

function replacePart(project: ProjectDocument, part: PartInstance): ProjectDocument {
  return { ...project, parts: project.parts.map((p) => (p.id === part.id ? part : p)) }
}

/** Where a board of `partId` goes when it is mounted on `host` at `header` (9.10, ADR-091). */
function planMount(
  project: ProjectDocument,
  child: { id: string; partId: string; name: string; transform: Transform },
  hostId: string,
  headerInput: string | undefined,
): { mount: PartMount; transform: Transform; fits: boolean; offer: MountOffer | undefined } {
  const spec = partCatalog.get(child.partId)?.mount
  if (!spec) {
    throw new CommandError(
      `"${child.name}" (${child.partId}) is not an expansion board, so it cannot be mounted on another part.`,
    )
  }
  if (hostId === child.id) throw new CommandError('A part cannot be mounted on itself.')
  const host = findPart(project, hostId)
  // A board cannot be mounted on something that sits on it (that would make a loop).
  for (const part of mountedDescendants(project.parts, child.id)) {
    if (part.id === hostId) {
      throw new CommandError(
        `"${host.name}" is mounted on "${child.name}", so it cannot be its host.`,
      )
    }
  }
  const header = headerInput ?? spec.header
  const offer = findMountOffer(host.partId, header, partCatalog)
  if (offer) {
    const taken = project.parts.find(
      (p) => p.id !== child.id && p.mount?.hostId === hostId && p.mount.header === header,
    )
    if (taken) {
      throw new CommandError(
        `The ${header} header of "${host.name}" already holds "${taken.name}". Mount on "${taken.name}" to stack (if it has pass-through headers) or unmount it first.`,
      )
    }
  }
  const ribbon = spec.ribbon === true
  // A ribbon-cabled board (the GPIO breakout) is joined electrically but stays where it is.
  const snapped = ribbon
    ? child.transform
    : mountedTransform(host, offer ?? { origin: [0, 0.0101, 0] })
  return {
    mount: ribbon ? { hostId, header, ribbon: true } : { hostId, header },
    transform: snapped,
    fits: offer !== undefined && spec.header === header,
    offer,
  }
}

/** Sets a part's world transform and carries everything mounted on it along. */
export function applyTransform(
  project: ProjectDocument,
  id: string,
  transform: Transform,
): ProjectDocument {
  const part = findPart(project, id)
  const carried = retargetMounted(project.parts, id, part.transform, transform)
  return {
    ...project,
    parts: project.parts.map((p) => {
      if (p.id === id) return { ...p, transform }
      const next = carried.get(p.id)
      return next ? { ...p, transform: next } : p
    }),
  }
}

function setMount(project: ProjectDocument, id: string, mount: PartMount | null): ProjectDocument {
  return {
    ...project,
    parts: project.parts.map((p) => {
      if (p.id !== id) return p
      const next = { ...p }
      delete next.mount
      return mount ? { ...next, mount } : next
    }),
  }
}

export const addPart = defineCommand({
  name: 'add_part',
  description:
    'Place a part from the library in the scene. partId is a library id such as "uno" or "led_5mm"; id must be new and unique in the project. An expansion board (a shield such as "shield_lcd_keypad") can be mounted on a host board instead of placed on its own: pass mountOn {hostId, header?}; it snaps onto the host, its pins join the host pins (no wires) and it moves with the host.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1).max(64),
    partId: z.string().min(1),
    name: z.string().min(1).max(100),
    transform: transformSchema.optional(),
    mountOn: z
      .object({
        hostId: z
          .string()
          .min(1)
          .describe(
            'Id of the host part instance (a board, or a shield with pass-through headers).',
          ),
        header: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Which header of the host; default: the one the board is made for (arduino_r3 for Uno shields).',
          ),
      })
      .optional(),
  }),
  execute(project, input) {
    if (project.parts.some((p) => p.id === input.id)) {
      throw new CommandError(`A part with id "${input.id}" already exists.`)
    }
    let part: PartInstance = {
      id: input.id,
      partId: input.partId,
      name: input.name,
      transform: input.transform ?? IDENTITY_TRANSFORM,
      properties: cardProperties(project, input.partId, input.id, {}),
      pinLabels: {},
    }
    if (input.mountOn) {
      const plan = planMount(project, part, input.mountOn.hostId, input.mountOn.header)
      part = { ...part, transform: plan.transform, mount: plan.mount }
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
    /** Boards that were mounted on the removed part and are mounted on it again. */
    childMounts: z.array(z.object({ id: z.string().min(1), mount: partMountSchema })).optional(),
    /** All water hoses as they were, when the removed part had one. */
    hoses: z.array(waterHoseSchema).optional(),
  }),
  execute(project, { part, index, wires, device, childMounts, hoses }) {
    if (project.parts.some((p) => p.id === part.id)) {
      throw new CommandError(`A part with id "${part.id}" already exists.`)
    }
    const parts = [...project.parts]
    parts.splice(Math.min(index, parts.length), 0, part)
    const mounts = new Map((childMounts ?? []).map((c) => [c.id, c.mount]))
    return {
      project: {
        ...project,
        parts: parts.map((p) => {
          const mount = mounts.get(p.id)
          return mount ? { ...p, mount } : p
        }),
        wires: [...project.wires, ...wires],
        devices: device ? [...project.devices, device] : project.devices,
        ...(hoses
          ? {
              environment: {
                ...project.environment,
                water: { ...project.environment.water, hoses },
              },
            }
          : {}),
      },
      output: { part },
      inverse: { name: 'remove_part', input: { id: part.id } },
    }
  },
})

export const removePart = defineCommand({
  name: 'remove_part',
  description:
    'Delete a placed part. Its wires and its device (firmware link) are removed too. Boards mounted on it stay where they are, unmounted.',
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
    const childMounts = project.parts
      .filter((p) => p.mount?.hostId === id)
      .map((p) => ({ id: p.id, mount: p.mount! }))
    const { water } = project.environment
    const left = pruneHoses(water, new Set(project.parts.map((p) => p.id).filter((p) => p !== id)))
    return {
      project: {
        ...project,
        parts: project.parts
          .filter((p) => p.id !== id)
          .map((p) => {
            if (p.mount?.hostId !== id) return p
            const next = { ...p }
            delete next.mount
            return next
          }),
        wires: project.wires.filter((w) => !touches(w)),
        devices: project.devices.filter((d) => d.partInstanceId !== id),
        ...(left !== water ? { environment: { ...project.environment, water: left } } : {}),
      },
      output: { removedWires: wires.length },
      inverse: {
        name: 'restore_part',
        input: {
          part,
          index,
          wires,
          device,
          ...(childMounts.length > 0 ? { childMounts } : {}),
          ...(left !== water ? { hoses: water!.hoses } : {}),
        },
      },
    }
  },
})

export const movePart = defineCommand({
  name: 'move_part',
  description:
    'Set the position (metres), rotation (quaternion x,y,z,w) and scale of a part. Boards mounted on it (a shield, a stack of shields) move and turn with it. A mounted board cannot be moved on its own: move its host, or unmount it first.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), transform: transformSchema }),
  execute(project, { id, transform }) {
    const part = findPart(project, id)
    if (part.mount && !part.mount.ribbon && !sameTransform(part.transform, transform)) {
      const host = project.parts.find((p) => p.id === part.mount!.hostId)
      throw new CommandError(
        `"${part.name}" is mounted on "${host?.name ?? part.mount.hostId}": move the host (the board goes with it), or use unmount_part first.`,
      )
    }
    return {
      project: applyTransform(project, id, transform),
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
      properties: cardProperties(
        project,
        source.partId,
        newId,
        JSON.parse(JSON.stringify(source.properties)) as Record<string, unknown>,
      ),
      pinLabels: { ...source.pinLabels },
    }
    return {
      project: { ...project, parts: [...project.parts, copy] },
      output: { part: copy },
      inverse: { name: 'remove_part', input: { id: copy.id } },
    }
  },
})

export const mountPart = defineCommand({
  name: 'mount_part',
  description:
    "Mount an expansion board (a shield, later a HAT or a board that sits in a base board) on a host part. The board snaps onto the host's header, each of its header pins joins the host pin with the same id (no wires needed), and it moves with the host. A second board can stack on a board that has pass-through headers. Use this instead of wiring when a shield exists for the job. Two boards that use the same host pin, or a board that does not fit its host, show up as Problems (check_circuit).",
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1).describe('The expansion board to mount.'),
    hostId: z
      .string()
      .min(1)
      .describe('The host part instance (a board, or a shield with pass-through headers).'),
    header: z
      .string()
      .min(1)
      .optional()
      .describe('Which header of the host; default: the one the board is made for.'),
  }),
  output: z.object({
    part: partInstanceSchema,
    fits: z
      .boolean()
      .describe(
        'False when the host has no such header: the board is placed but flagged as a Problem.',
      ),
  }),
  execute(project, { id, hostId, header }) {
    const part = findPart(project, id)
    const plan = planMount(project, part, hostId, header)
    const moved = setMount(applyTransform(project, id, plan.transform), id, plan.mount)
    return {
      project: moved,
      output: { part: findPart(moved, id), fits: plan.fits },
      inverse: {
        name: 'restore_mount',
        input: { id, mount: part.mount ?? null, transform: part.transform },
      },
    }
  },
})

export const unmountPart = defineCommand({
  name: 'unmount_part',
  description:
    "Lift a mounted expansion board off its host. Without a transform it is placed 8 cm beside the host (along the host's X axis); boards stacked on it go with it. Wires to the board stay.",
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1), transform: transformSchema.optional() }),
  execute(project, { id, transform }) {
    const part = findPart(project, id)
    if (!part.mount) throw new CommandError(`"${part.name}" is not mounted on anything.`)
    const host = project.parts.find((p) => p.id === part.mount!.hostId)
    const beside =
      transform ??
      (host && !part.mount.ribbon
        ? mountedTransform(host, { origin: [0.08, 0, 0] })
        : part.transform)
    const moved = setMount(applyTransform(project, id, beside), id, null)
    return {
      project: moved,
      output: { transform: findPart(moved, id).transform },
      inverse: {
        name: 'restore_mount',
        input: { id, mount: part.mount, transform: part.transform },
      },
    }
  },
})

/** Internal: puts a board back to a mount (or none) and a transform. Inverse of mount_part and unmount_part. */
export const restoreMount = defineCommand({
  name: 'restore_mount',
  description: 'Put a board back on its previous mount and position (used by undo).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1),
    mount: partMountSchema.nullable(),
    transform: transformSchema,
  }),
  execute(project, { id, mount, transform }) {
    const part = findPart(project, id)
    const moved = setMount(applyTransform(project, id, transform), id, mount)
    return {
      project: moved,
      output: { part: findPart(moved, id) },
      inverse: {
        name: 'restore_mount',
        input: { id, mount: part.mount ?? null, transform: part.transform },
      },
    }
  },
})
