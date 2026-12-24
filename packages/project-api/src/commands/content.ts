import { z } from 'zod'
import {
  dashboardWidgetSchema,
  deviceSchema,
  environmentZoneSchema,
  fireItemSchema,
  partInstanceSchema,
  sceneModelSchema,
  sensorCurveEntrySchema,
  walkingPersonSchema,
  waterHoseSchema,
  waterItemSchema,
  wireSchema,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

const added = {
  parts: z.array(partInstanceSchema),
  devices: z.array(deviceSchema),
  wires: z.array(wireSchema),
  sensorCurves: z.array(sensorCurveEntrySchema),
  widgets: z.array(dashboardWidgetSchema),
  models: z.array(sceneModelSchema),
  zones: z.array(environmentZoneSchema),
  people: z.array(walkingPersonSchema),
  waterItems: z.array(waterItemSchema),
  hoses: z.array(waterHoseSchema),
  fireItems: z.array(fireItemSchema),
}

const contentSchema = z.object({
  ...added,
  /** Written like `write_file`: null removes the file. */
  files: z.array(z.object({ path: z.string().min(1), content: z.string().nullable() })),
})

/** Things to put into a project in one step. Lists left out stay as they are. */
export const contentInputSchema = contentSchema.partial()
export type ProjectContent = z.infer<typeof contentInputSchema>

type ListKey = keyof typeof added

/** Where each list lives in the document. Curves have no id: a part and a field name one. */
const LISTS: {
  [K in ListKey]: {
    get: (p: ProjectDocument) => readonly unknown[] | undefined
    set: (p: ProjectDocument, list: never[] | undefined) => ProjectDocument
  }
} = {
  parts: { get: (p) => p.parts, set: (p, l) => ({ ...p, parts: l ?? [] }) },
  devices: { get: (p) => p.devices, set: (p, l) => ({ ...p, devices: l ?? [] }) },
  wires: { get: (p) => p.wires, set: (p, l) => ({ ...p, wires: l ?? [] }) },
  sensorCurves: { get: (p) => p.sensorCurves, set: (p, l) => ({ ...p, sensorCurves: l }) },
  widgets: {
    get: (p) => p.dashboard?.widgets,
    set: (p, l) => ({ ...p, dashboard: l && { ...p.dashboard, widgets: l } }),
  },
  models: {
    get: (p) => p.scene.models,
    set: (p, l) => ({ ...p, scene: { ...p.scene, models: l } }),
  },
  zones: {
    get: (p) => p.environment.zones,
    set: (p, l) => ({ ...p, environment: { ...p.environment, zones: l } }),
  },
  people: {
    get: (p) => p.environment.people,
    set: (p, l) => ({ ...p, environment: { ...p.environment, people: l } }),
  },
  waterItems: {
    get: (p) => p.environment.water?.items,
    set: (p, l) => ({
      ...p,
      environment: { ...p.environment, water: { ...p.environment.water, items: l } },
    }),
  },
  hoses: {
    get: (p) => p.environment.water?.hoses,
    set: (p, l) => ({
      ...p,
      environment: { ...p.environment, water: { ...p.environment.water, hoses: l } },
    }),
  },
  fireItems: {
    get: (p) => p.environment.fire?.items,
    set: (p, l) => ({
      ...p,
      environment: { ...p.environment, fire: { ...p.environment.fire, items: l } },
    }),
  },
}

const keyOf = (list: ListKey, entry: unknown): string => {
  if (list === 'sensorCurves') {
    const c = entry as { partInstanceId: string; field: string }
    return `${c.partInstanceId}/${c.field}`
  }
  return (entry as { id: string }).id
}

/** Writes files and returns what brings the old ones back. */
function writeFiles(project: ProjectDocument, writes: ProjectContent['files'] = []) {
  let files = project.files
  const before: { path: string; content: string | null }[] = []
  for (const { path, content } of writes) {
    const old = files.find((f) => f.path === path)
    before.unshift({ path, content: old?.content ?? null })
    if (content === null) files = files.filter((f) => f.path !== path)
    else if (old) files = files.map((f) => (f.path === path ? { path, content } : f))
    else files = [...files, { path, content }]
  }
  return { project: writes.length ? { ...project, files } : project, before }
}

/**
 * Puts a marketplace circuit, world or code into the open project as one undo step (Phase 11, 11.5).
 * User-only: the assistant builds with the single commands, which explain themselves.
 */
export const addContent = defineCommand({
  name: 'add_content',
  description: 'Add many parts, wires, files and room objects in one step. User only.',
  group: 'build',
  mutates: true,
  costly: false,
  input: contentInputSchema,
  execute(project, input: ProjectContent) {
    let next = project
    const removed: Partial<Record<ListKey, string[]>> = {}
    for (const list of Object.keys(LISTS) as ListKey[]) {
      const entries = input[list]
      if (!entries?.length) continue
      const current = LISTS[list].get(next) ?? []
      const taken = new Set(current.map((e) => keyOf(list, e)))
      const keys = entries.map((e) => keyOf(list, e))
      if (keys.some((k) => taken.has(k)) || new Set(keys).size !== keys.length) {
        throw new CommandError(`Some ${list} are already in the project.`)
      }
      next = LISTS[list].set(next, [...current, ...entries] as never[])
      removed[list] = keys
    }
    const partIds = new Set(next.parts.map((p) => p.id))
    const loose = [
      ...(input.wires ?? []).flatMap((w) => [w.from.partInstanceId, w.to.partInstanceId]),
      ...(input.devices ?? []).map((d) => d.partInstanceId),
    ].find((id) => !partIds.has(id))
    if (loose) throw new CommandError(`No part with id "${loose}".`)
    const files = writeFiles(next, input.files)
    return {
      project: files.project,
      output: { partIds: removed.parts ?? [] },
      inverse: { name: 'remove_content', input: { ...removed, files: files.before } },
    }
  },
})

export const removeContent = defineCommand({
  name: 'remove_content',
  description: 'Undo of add_content. User only.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    ...(Object.fromEntries(
      Object.keys(added).map((k) => [k, z.array(z.string()).optional()]),
    ) as Record<ListKey, z.ZodOptional<z.ZodArray<z.ZodString>>>),
    files: contentSchema.shape.files.optional(),
  }),
  execute(project, input) {
    let next = project
    const back: Record<string, unknown> = {}
    for (const list of Object.keys(LISTS) as ListKey[]) {
      const keys = new Set(input[list] ?? [])
      if (keys.size === 0) continue
      const current = LISTS[list].get(next) ?? []
      back[list] = current.filter((e) => keys.has(keyOf(list, e)))
      const kept = current.filter((e) => !keys.has(keyOf(list, e)))
      next = LISTS[list].set(next, (kept.length ? kept : undefined) as never[] | undefined)
    }
    const files = writeFiles(next, input.files)
    return {
      project: files.project,
      output: {},
      inverse: { name: 'add_content', input: { ...back, files: files.before } },
    }
  },
})
