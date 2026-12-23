import { z } from 'zod'
import {
  createWaterItem,
  hoseProblem,
  overWaterItem,
  plantPotSchema,
  pruneHoses,
  tankCapacityL,
  transformSchema,
  waterContainerAt,
  waterDropPose,
  waterHoseSchema,
  waterItemSchema,
  waterItems,
  waterLeakSchema,
  waterRainSchema,
  waterSettingsSchema,
  waterTankSchema,
  waterTapSchema,
  type ProjectDocument,
  type WaterItem,
  type WaterSettings,
} from '@cirku/project-format'
import { CommandError, defineCommand, type Invocation } from '../command'
import { applyTransform } from './parts'

/** Tanks, plant pots, taps, hoses and rain (Water Simulation v1, ADR-104). */

const idSchema = z.string().min(1).max(64)

function withWater(project: ProjectDocument, water: WaterSettings | undefined): ProjectDocument {
  const environment = { ...project.environment }
  if (water) environment.water = water
  else delete environment.water
  return { ...project, environment }
}

/** Puts the water back as it is in `project`, with the places of the parts `moved` took along. */
function restore(project: ProjectDocument, moved: readonly string[] = []): Invocation {
  return {
    name: 'restore_water',
    input: {
      water: project.environment.water ?? null,
      transforms: project.parts
        .filter((p) => moved.includes(p.id))
        .map((p) => ({ id: p.id, transform: p.transform })),
    },
  }
}

function findItem(project: ProjectDocument, id: string): WaterItem {
  const item = waterItems(project.environment.water).find((i) => i.id === id)
  if (!item) throw new CommandError(`There is no tank, pot or tap "${id}".`)
  return item
}

function freeId(base: string, taken: readonly { id: string }[]): string {
  for (let n = 1; ; n++) {
    if (!taken.some((t) => t.id === `${base}-${n}`)) return `${base}-${n}`
  }
}

/** A free place behind the circuit, so a new tank does not land on a board. */
function freeSpot(project: ProjectDocument): [number, number, number] {
  const items = waterItems(project.environment.water)
  const back = Math.min(-0.1, ...project.parts.map((p) => p.transform.position[2]))
  const z = Math.round((back - 0.22) * 100) / 100
  for (let n = 0; ; n++) {
    // 0, 0.3, -0.3, 0.6, -0.6, ...
    const x = (n % 2 === 0 ? -1 : 1) * Math.ceil(n / 2) * 0.3 || 0
    const taken = items.some((i) => {
      const reach = i.kind === 'tap' ? 0.1 : i.widthM / 2 + 0.12
      return Math.abs(i.position[0] - x) < reach && Math.abs(i.position[2] - z) < reach
    })
    if (!taken) return [x, 0, z]
  }
}

function tidy(item: WaterItem): WaterItem {
  const valid = waterItemSchema.parse(item)
  if (valid.kind !== 'tank') return valid
  // The settings never ask for more water than fits.
  return { ...valid, litres: Math.min(valid.litres, tankCapacityL(valid)) }
}

/** Every setting of every kind; the ones of another kind are ignored. */
const settingsSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  position: waterTankSchema.shape.position
    .optional()
    .describe('Middle of the bottom, metres. y above 0 puts it on a stand.'),
  widthM: z
    .number()
    .min(0.03)
    .max(5)
    .optional()
    .describe('Tank: width, or diameter when round. Pot: top diameter.'),
  heightM: z.number().min(0.03).max(5).optional(),
  shape: waterTankSchema.shape.shape.optional().describe('Tank only.'),
  depthM: waterTankSchema.shape.depthM.optional().describe('Tank only: front to back, for a box.'),
  litres: waterTankSchema.shape.litres.optional().describe('Tank only: water at the start.'),
  ntu: waterTankSchema.shape.ntu.describe('Tank only: cloudiness at the start, 0 to 3000 NTU.'),
  saltPpt: waterTankSchema.shape.saltPpt.describe(
    'Tank only: salt at the start in g/L (sea water = 35).',
  ),
  leak: waterLeakSchema.optional().describe('Tank only: a leak in the wall.'),
  leakHeightM: waterTankSchema.shape.leakHeightM.describe('Tank only: height of the leak.'),
  lid: waterTankSchema.shape.lid.describe('Tank only: keeps rain out.'),
  sensorHolder: waterTankSchema.shape.sensorHolder.describe(
    'Tank only: holder on the rim that points an HC-SR04 at the water.',
  ),
  soilMoisturePct: plantPotSchema.shape.soilMoisturePct
    .optional()
    .describe('Pot only: soil moisture at the start.'),
  drying: plantPotSchema.shape.drying.describe('Pot only: how fast the soil dries out.'),
  flowLpm: waterTapSchema.shape.flowLpm.optional().describe('Tap only: litres per minute.'),
  open: waterTapSchema.shape.open.describe('Tap only: open at the start.'),
})

function defined(patch: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
}

export const addWaterItem = defineCommand({
  name: 'add_water_item',
  description:
    'Add a water tank, a plant pot or a water tap to the 3D world. Only `kind` is needed; the rest gets sensible defaults (a 20 x 12 x 15 cm tank with 2.5 L, a 14 cm pot, a 6 L/min tap). Water moves while the simulation runs: connect them with add_hose and put parts in them with place_in_water.',
  group: 'build',
  mutates: true,
  costly: false,
  input: settingsSchema.extend({
    kind: z.enum(['tank', 'pot', 'tap']),
    id: idSchema.optional(),
  }),
  execute(project, { kind, id: wantedId, ...settings }) {
    const water = project.environment.water ?? {}
    const items = water.items ?? []
    const id = wantedId ?? freeId(kind, items)
    if (items.some((i) => i.id === id)) throw new CommandError(`"${id}" already exists.`)
    const item = tidy({
      ...createWaterItem({ id, kind, existing: items, position: freeSpot(project) }),
      ...defined(settings),
    } as WaterItem)
    return {
      project: withWater(project, { ...water, items: [...items, item] }),
      output: { item },
      inverse: restore(project),
    }
  },
})

/** Moves the parts that stand in (or hang on) `before` along to where `after` is. */
function carryParts(
  project: ProjectDocument,
  before: WaterItem,
  after: WaterItem,
): { project: ProjectDocument; moved: string[] } {
  if (before.kind === 'tap' || after.kind === 'tap') return { project, moved: [] }
  const delta = after.position.map((v, i) => v - before.position[i]!)
  const resized = after.heightM !== before.heightM
  if (delta.every((d) => d === 0) && !resized) return { project, moved: [] }
  const items = waterItems(project.environment.water)
  const inside = project.parts.filter(
    (p) => !p.mount && waterContainerAt(items, p.transform.position)?.id === before.id,
  )
  let next = project
  for (const part of inside) {
    const [x, y, z] = part.transform.position
    const position: [number, number, number] = [x + delta[0]!, y + delta[1]!, z + delta[2]!]
    if (resized) {
      const pose = waterDropPose(part.partId, position, [after])
      if (pose) position[1] = pose.position[1]
    }
    next = applyTransform(next, part.id, { ...part.transform, position })
  }
  // Boards mounted on a part move with it, so they need their old place back too.
  const moved = next.parts
    .filter((p, i) => p.transform !== project.parts[i]!.transform)
    .map((p) => p.id)
  return { project: next, moved }
}

export const updateWaterItem = defineCommand({
  name: 'update_water_item',
  description:
    'Change a tank, plant pot or tap: name, place, size, water, cloudiness, salt, leak, lid, soil moisture or flow. These are the start values of a run. Parts standing in a tank or pot move along with it.',
  group: 'build',
  mutates: true,
  costly: false,
  input: settingsSchema.extend({ id: idSchema }),
  execute(project, { id, ...patch }) {
    const before = findItem(project, id)
    const after = tidy({ ...before, ...defined(patch) } as WaterItem)
    const carried = carryParts(project, before, after)
    const water = project.environment.water!
    return {
      project: withWater(carried.project, {
        ...water,
        items: water.items!.map((i) => (i.id === id ? after : i)),
      }),
      output: { item: after },
      inverse: restore(project, carried.moved),
    }
  },
})

export const removeWaterItem = defineCommand({
  name: 'remove_water_item',
  description: 'Remove a tank, plant pot or tap with its hoses. Parts that stood in it stay.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    findItem(project, id)
    const water = project.environment.water!
    const partIds = new Set(project.parts.map((p) => p.id))
    return {
      project: withWater(
        project,
        pruneHoses({ ...water, items: water.items!.filter((i) => i.id !== id) }, partIds),
      ),
      output: { id },
      inverse: restore(project),
    }
  },
})

export const addHose = defineCommand({
  name: 'add_hose',
  description:
    'Lay a water hose. `from`: a pump, valve or flow sensor ({"kind":"part","id"}), or a tank (its outlet at the bottom, water flows down by itself) or tap ({"kind":"item","id"}). `to`: a tank or pot (item), a valve or flow sensor (part, in line: give it a second hose for its outlet), or {"kind":"floor","position"}. The mini pump has no inlet hose: it stands in the tank it empties (place_in_water).',
  group: 'build',
  mutates: true,
  costly: false,
  input: waterHoseSchema.extend({ id: idSchema.optional() }),
  execute(project, input) {
    const water = project.environment.water ?? {}
    const hoses = water.hoses ?? []
    const hose = { ...input, id: input.id ?? freeId('hose', hoses) }
    if (hoses.some((h) => h.id === hose.id)) {
      throw new CommandError(`Hose "${hose.id}" already exists.`)
    }
    const problem = hoseProblem(hose, waterItems(water), project.parts, hoses)
    if (problem) throw new CommandError(problem)
    return {
      project: withWater(project, { ...water, hoses: [...hoses, hose] }),
      output: { hose },
      inverse: restore(project),
    }
  },
})

export const removeHose = defineCommand({
  name: 'remove_hose',
  description: 'Remove a water hose.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    const water = project.environment.water
    if (!water?.hoses?.some((h) => h.id === id)) {
      throw new CommandError(`Hose "${id}" does not exist.`)
    }
    return {
      project: withWater(project, { ...water, hoses: water.hoses.filter((h) => h.id !== id) }),
      output: { id },
      inverse: restore(project),
    }
  },
})

export const setRain = defineCommand({
  name: 'set_rain',
  description:
    'Rain in the 3D world: off, light (2 mm per hour), medium (10) or heavy (50). It fills open tanks and pots and wets rain sensors, also while the simulation runs. `rainHourSec` is how many simulated seconds one hour of rain takes (default 60).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    rain: waterRainSchema.optional(),
    rainHourSec: waterSettingsSchema.shape.rainHourSec,
  }),
  execute(project, patch) {
    const water = { ...project.environment.water, ...defined(patch) }
    return {
      project: withWater(project, water),
      output: { rain: water.rain ?? 'off', rainHourSec: water.rainHourSec ?? 60 },
      inverse: restore(project),
    }
  },
})

export const placeInWater = defineCommand({
  name: 'place_in_water',
  description:
    'Put a part where it belongs in a tank or pot: a pump, water level, turbidity or salinity sensor on the bottom, a float switch near the rim, an HC-SR04 in the holder on the rim looking down at the water, a soil sensor in the soil of a pot. `offset` [x, z] in metres from the middle keeps several parts apart.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    partId: idSchema.describe('Id of the placed part.'),
    itemId: idSchema.describe('Id of the tank or pot.'),
    offset: z.tuple([z.number(), z.number()]).optional(),
  }),
  output: z.object({ transform: transformSchema }),
  execute(project, { partId, itemId, offset }) {
    const part = project.parts.find((p) => p.id === partId)
    if (!part) throw new CommandError(`No part with id "${partId}".`)
    const item = findItem(project, itemId)
    const [x, , z] = item.position
    const at: [number, number, number] = [x + (offset?.[0] ?? 0), 0, z + (offset?.[1] ?? 0)]
    if (offset && !overWaterItem(item, at[0], at[2])) {
      throw new CommandError(`That offset is outside "${item.name}".`)
    }
    const pose = waterDropPose(part.partId, at, [item])
    if (!pose) throw new CommandError(`"${part.name}" does not go in "${item.name}".`)
    const transform = {
      ...part.transform,
      position: pose.position,
      rotation: pose.rotation ?? part.transform.rotation,
    }
    return {
      project: applyTransform(project, partId, transform),
      output: { transform },
      inverse: { name: 'move_part', input: { id: partId, transform: part.transform } },
    }
  },
})

export const restoreWater = defineCommand({
  name: 'restore_water',
  description: 'Put back all tanks, pots, taps, hoses and rain as they were (used by undo).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    water: waterSettingsSchema.nullable(),
    transforms: z.array(z.object({ id: idSchema, transform: transformSchema })).optional(),
  }),
  output: z.object({}),
  execute(project, { water, transforms = [] }) {
    const places = new Map(transforms.map((t) => [t.id, t.transform]))
    const next = {
      ...project,
      parts: project.parts.map((p) => {
        const transform = places.get(p.id)
        return transform ? { ...p, transform } : p
      }),
    }
    return {
      project: withWater(next, water ?? undefined),
      output: {},
      inverse: restore(project, [...places.keys()]),
    }
  },
})
