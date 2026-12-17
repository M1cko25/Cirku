import { z } from 'zod'
import {
  IDENTITY_TRANSFORM,
  deviceSchema,
  partInstanceSchema,
  pinRefSchema,
  transformSchema,
  wireSchema,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'
import { addWire } from './wires'

/** `w1`, `w2`, ... : the first unused id, so commands that make ids stay deterministic. */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`
}

export const MINIMAL_ARDUINO_SKETCH = 'void setup() {\n}\n\nvoid loop() {\n}\n'

export const addDevice = defineCommand({
  name: 'add_device',
  description:
    'Place a programmable board (Uno, Mega, ESP32, Pico, Raspberry Pi...) AND link it to a firmware file in one undoable step. Use write_file afterwards to set the code. id defaults to a free "board-N".',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    partId: z.string().min(1),
    id: z.string().min(1).max(64).optional(),
    name: z.string().min(1).max(100).optional(),
    transform: transformSchema.optional(),
    language: deviceSchema.shape.language.default('arduino'),
    mainFile: z.string().min(1).optional(),
    sketch: z.string().optional(),
  }),
  output: z.object({ part: partInstanceSchema, device: deviceSchema }),
  execute(project, input) {
    const id =
      input.id ??
      nextId(
        'board-',
        project.parts.map((p) => p.id),
      )
    if (project.parts.some((p) => p.id === id)) {
      throw new CommandError(`A part with id "${id}" already exists.`)
    }
    const extension = input.language === 'arduino' ? 'sketch.ino' : 'main.py'
    const mainFile = input.mainFile ?? `${id}/${extension}`
    if (project.files.some((f) => f.path === mainFile)) {
      throw new CommandError(`A file "${mainFile}" already exists.`)
    }
    const part = {
      id,
      partId: input.partId,
      name: input.name ?? id,
      transform: input.transform ?? IDENTITY_TRANSFORM,
      properties: {},
      pinLabels: {},
    }
    const device = { id: `dev-${id}`, partInstanceId: id, language: input.language, mainFile }
    const content = input.sketch ?? (input.language === 'arduino' ? MINIMAL_ARDUINO_SKETCH : '')
    return {
      project: {
        ...project,
        parts: [...project.parts, part],
        devices: [...project.devices, device],
        files: [...project.files, { path: mainFile, content }],
      } satisfies ProjectDocument,
      output: { part, device },
      inverse: {
        name: 'batch',
        input: {
          steps: [
            { name: 'write_file', input: { path: mainFile, content: null } },
            { name: 'remove_part', input: { id } },
          ],
        },
      },
    }
  },
})

export const connectPins = defineCommand({
  name: 'connect_pins',
  description:
    'Wire one pin to another: from and to are {partInstanceId, pinId} (pin ids come from get_part_datasheet; breadboard holes like "a1" work too). The wire id is made for you. A pin or hole takes only one wire.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    from: pinRefSchema,
    to: pinRefSchema,
    color: wireSchema.shape.color.optional(),
  }),
  output: z.object({ wire: wireSchema }),
  execute(project, input) {
    const id = nextId(
      'wire-',
      project.wires.map((w) => w.id),
    )
    return addWire.execute(project, {
      id,
      from: input.from,
      to: input.to,
      color: input.color ?? '#e5484d',
      bends: [],
    })
  },
})
