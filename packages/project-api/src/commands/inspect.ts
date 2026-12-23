import { z } from 'zod'
import {
  environmentSchema,
  environmentZoneSchema,
  partInstanceSchema,
  transformSchema,
  walkingPersonSchema,
  wireSchema,
  type ProjectDocument,
} from '@cirku/project-format'
import { defineCommand } from '../command'

const pinKey = (partInstanceId: string, pinId: string) => `${partInstanceId}.${pinId}`

export const getProject = defineCommand({
  name: 'get_project',
  description:
    'Overview of the open project: name, every placed part (id, library part, name), boards with their firmware file, source file paths and counts. Start here, then use the specific inspect commands.',
  group: 'inspect',
  mutates: false,
  costly: false,
  input: z.object({}),
  output: z.object({
    id: z.string(),
    name: z.string(),
    parts: z.array(
      z.object({
        id: z.string(),
        partId: z.string(),
        name: z.string(),
        /** Id of the host part when this is a mounted expansion board. */
        mountedOn: z.string().optional(),
      }),
    ),
    devices: z.array(
      z.object({ partInstanceId: z.string(), language: z.string(), mainFile: z.string() }),
    ),
    files: z.array(z.string()),
    wireCount: z.number().int(),
  }),
  execute(project) {
    return {
      project,
      output: {
        id: project.id,
        name: project.name,
        parts: project.parts.map((p) => ({
          id: p.id,
          partId: p.partId,
          name: p.name,
          ...(p.mount ? { mountedOn: p.mount.hostId } : {}),
        })),
        devices: project.devices.map((d) => ({
          partInstanceId: d.partInstanceId,
          language: d.language,
          mainFile: d.mainFile,
        })),
        files: project.files.map((f) => f.path),
        wireCount: project.wires.length,
      },
    }
  },
})

export const getSceneGraph = defineCommand({
  name: 'get_scene_graph',
  description:
    'The 3D scene: every part with its position (metres), rotation (quaternion) and properties, plus environment, zones and moving objects (`people`: persons, cars, balls and own 3D files) and water (`environment.water`: tanks, pots, taps, hoses, rain) and fire (`environment.fire`: candles, fires, smoke sources, burnable boxes). Room model files are listed without their data.',
  group: 'inspect',
  mutates: false,
  costly: false,
  input: z.object({}),
  output: z.object({
    parts: z.array(partInstanceSchema),
    environment: environmentSchema,
    zones: z.array(environmentZoneSchema),
    people: z.array(walkingPersonSchema),
    models: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        role: z.string().optional(),
        transform: transformSchema,
      }),
    ),
  }),
  execute(project) {
    return {
      project,
      output: {
        parts: project.parts,
        environment: project.environment,
        zones: project.environment.zones ?? [],
        people: project.environment.people ?? [],
        models: (project.scene.models ?? []).map((m) => ({
          id: m.id,
          name: m.name,
          role: m.role,
          transform: m.transform,
        })),
      },
    }
  },
})

/** Pins that are joined by wires, grouped. Breadboard strips are not expanded here. */
export function wiredNets(project: ProjectDocument): string[][] {
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    let root = k
    while (parent.get(root) !== root) root = parent.get(root) ?? root
    parent.set(k, root)
    return root
  }
  const add = (k: string) => {
    if (!parent.has(k)) parent.set(k, k)
  }
  for (const w of project.wires) {
    const a = pinKey(w.from.partInstanceId, w.from.pinId)
    const b = pinKey(w.to.partInstanceId, w.to.pinId)
    add(a)
    add(b)
    parent.set(find(a), find(b))
  }
  const groups = new Map<string, string[]>()
  for (const k of parent.keys()) {
    const root = find(k)
    groups.set(root, [...(groups.get(root) ?? []), k])
  }
  return [...groups.values()].map((g) => g.sort()).sort((x, y) => x[0]!.localeCompare(y[0]!))
}

export const getWiring = defineCommand({
  name: 'get_wiring',
  description:
    'All wires, and the nets they form (groups of pins joined by wires, written "partId.pinId"). Breadboard strips are not expanded: wires into the same breadboard strip appear as separate nets.',
  group: 'inspect',
  mutates: false,
  costly: false,
  input: z.object({}),
  output: z.object({ wires: z.array(wireSchema), nets: z.array(z.array(z.string())) }),
  execute(project) {
    return { project, output: { wires: project.wires, nets: wiredNets(project) } }
  },
})
