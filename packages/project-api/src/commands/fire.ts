import { z } from 'zod'
import {
  burnSchema,
  createFireItem,
  fireItems,
  fireItemSchema,
  fireSettingsSchema,
  fireWidthM,
  MAX_BURN_BOXES,
  MAX_BURNING,
  type FireItem,
  type FireSettings,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand, type Invocation } from '../command'

/** Fires, smoke and burnable boxes (Fire and Smoke Simulation v1, ADR-106). */

const idSchema = z.string().min(1).max(64)

function withFire(project: ProjectDocument, fire: FireSettings | undefined): ProjectDocument {
  const environment = { ...project.environment }
  if (fire) environment.fire = fire
  else delete environment.fire
  return { ...project, environment }
}

function restore(project: ProjectDocument): Invocation {
  return { name: 'restore_fire', input: { fire: project.environment.fire ?? null } }
}

/** A free place in front of the circuit, so a new fire is seen and does not land on a board. */
function freeSpot(project: ProjectDocument): [number, number, number] {
  const items = fireItems(project.environment.fire)
  const front = Math.max(0.1, ...project.parts.map((p) => p.transform.position[2]))
  const z = Math.round((front + 0.3) * 100) / 100
  for (let n = 0; ; n++) {
    // 0, 0.4, -0.4, 0.8, -0.8, ...
    const x = (n % 2 === 0 ? -1 : 1) * Math.ceil(n / 2) * 0.4 || 0
    const taken = items.some((i) => {
      const reach = fireWidthM(i) / 2 + 0.15
      return Math.abs(i.position[0] - x) < reach && Math.abs(i.position[2] - z) < reach
    })
    if (!taken) return [x, 0, z]
  }
}

const settingsSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  position: fireItemSchema.shape.position
    .optional()
    .describe('Middle of the bottom, metres. y above 0 puts it on a table.'),
  sizeM: fireItemSchema.shape.sizeM.describe('Fire only: width, 0.05 to 1 m.'),
  smoke: fireItemSchema.shape.smoke.describe('Fire and smoke source: 0 (low) to 1 (heavy).'),
  start: fireItemSchema.shape.start.describe(
    'Not for boxes: lit when the run starts (run), after delaySec (delay), or by hand (hand).',
  ),
  delaySec: fireItemSchema.shape.delaySec.describe('Seconds before it starts, with start "delay".'),
  growSec: fireItemSchema.shape.growSec.describe(
    'Fire only: seconds until it has its full size; 0 = at once.',
  ),
  boxM: fireItemSchema.shape.boxM.describe('Box only: width, height and depth, metres.'),
  canBurn: fireItemSchema.shape.canBurn.describe('Box only: false makes it a plain box.'),
  burn: burnSchema
    .optional()
    .describe('Box only: material (paper lights fastest, then fabric, then wood) and burn time.'),
})

function defined(patch: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
}

export const addFireItem = defineCommand({
  name: 'add_fire_item',
  description: `Add a candle, a fire, a smoke source or a burnable box to the 3D world. Only \`kind\` is needed. While the simulation runs, fires give heat, light and smoke to the sensors around them, spread to burnable boxes and models (update_model \`burn\`), and go out when a hose (add_hose to the floor under them) or rain wets them. At most ${MAX_BURNING} fires and smoke sources.`,
  group: 'build',
  mutates: true,
  costly: false,
  input: settingsSchema.extend({
    kind: z.enum(['candle', 'fire', 'smoke', 'box']),
    id: idSchema.optional(),
  }),
  execute(project, { kind, id: wantedId, ...settings }) {
    const fire = project.environment.fire ?? {}
    const items = fire.items ?? []
    let n = 1
    while (items.some((i) => i.id === `${kind}-${n}`)) n++
    const id = wantedId ?? `${kind}-${n}`
    if (items.some((i) => i.id === id)) throw new CommandError(`"${id}" already exists.`)
    const boxes = items.filter((i) => i.kind === 'box').length
    if (kind === 'box' ? boxes >= MAX_BURN_BOXES : items.length - boxes >= MAX_BURNING) {
      throw new CommandError(
        kind === 'box'
          ? `A project can have ${MAX_BURN_BOXES} burnable boxes.`
          : `A project can have ${MAX_BURNING} fires and smoke sources.`,
      )
    }
    const item = fireItemSchema.parse({
      ...createFireItem({ id, kind, existing: items, position: freeSpot(project) }),
      ...defined(settings),
    })
    return {
      project: withFire(project, { ...fire, items: [...items, item] }),
      output: { item },
      inverse: restore(project),
    }
  },
})

export const updateFireItem = defineCommand({
  name: 'update_fire_item',
  description:
    'Change a candle, fire, smoke source or burnable box: name, place, size, smoke, start, growth, material or burn time. These are the start values of a run.',
  group: 'build',
  mutates: true,
  costly: false,
  input: settingsSchema.extend({ id: idSchema }),
  execute(project, { id, ...patch }) {
    const fire = project.environment.fire
    const before = findItem(project, id)
    const after = fireItemSchema.parse({ ...before, ...defined(patch) })
    return {
      project: withFire(project, {
        ...fire,
        items: fire!.items!.map((i) => (i.id === id ? after : i)),
      }),
      output: { item: after },
      inverse: restore(project),
    }
  },
})

function findItem(project: ProjectDocument, id: string): FireItem {
  const item = fireItems(project.environment.fire).find((i) => i.id === id)
  if (!item) throw new CommandError(`There is no fire, smoke source or box "${id}".`)
  return item
}

export const removeFireItem = defineCommand({
  name: 'remove_fire_item',
  description: 'Remove a candle, fire, smoke source or burnable box.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: idSchema }),
  execute(project, { id }) {
    findItem(project, id)
    const fire = project.environment.fire!
    return {
      project: withFire(project, { ...fire, items: fire.items!.filter((i) => i.id !== id) }),
      output: { id },
      inverse: restore(project),
    }
  },
})

export const setSmokeRoom = defineCommand({
  name: 'set_smoke_room',
  description:
    'The room the smoke collects in: `roomM` [width, depth, height] in metres around the middle of the scene (default 4 x 4 x 2.5), and how fast the smoke clears (slow, normal, fast).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    roomM: fireSettingsSchema.shape.roomM,
    clearing: fireSettingsSchema.shape.clearing,
  }),
  execute(project, patch) {
    const fire = { ...project.environment.fire, ...defined(patch) }
    return {
      project: withFire(project, fire),
      output: {},
      inverse: restore(project),
    }
  },
})

export const restoreFire = defineCommand({
  name: 'restore_fire',
  description: 'Put back all fires, smoke sources and burnable boxes as they were (used by undo).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ fire: fireSettingsSchema.nullable() }),
  output: z.object({}),
  execute(project, { fire }) {
    return { project: withFire(project, fire ?? undefined), output: {}, inverse: restore(project) }
  },
})
