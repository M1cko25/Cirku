import { z } from 'zod'
import {
  realNetworkSchema,
  sensorCurveSchema,
  sensorFieldSchema,
  type SensorCurveEntry,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

/**
 * Real-internet bridge settings (Phase 8, 8.1/8.6, ADR-077). User-only: the assistant and MCP
 * clients cannot call it (see `USER_ONLY_COMMANDS`), so an AI can never open the project to the
 * internet or mark a host as allowed.
 */
export const setRealNetwork = defineCommand({
  name: 'set_real_network',
  description:
    'Turn the real-internet bridge on or off and set which hosts are real or simulated. User only.',
  group: 'build',
  mutates: true,
  costly: false,
  input: realNetworkSchema.nullable(),
  execute(project, settings) {
    const prev = project.realNetwork ?? null
    const next = { ...project }
    if (settings === null) delete next.realNetwork
    else next.realNetwork = settings
    return {
      project: next,
      output: { realNetwork: settings },
      inverse: { name: 'set_real_network', input: prev },
    }
  },
})

/**
 * Sensor curve (Phase 8, 8.4): replaces what a sensor reads from the room while running, e.g. soil
 * drying over a day. `curve: null` removes it. Allowed for the assistant: it only changes inputs.
 */
export const setSensorCurve = defineCommand({
  name: 'set_sensor_curve',
  description:
    'Give a sensor a scripted value curve while the simulation runs (dayNight, dryingSoil, noise, steps), or remove it with curve null. dayLengthSec makes one curve day last that many simulated seconds (600 = a day in 10 minutes).',
  group: 'world',
  mutates: true,
  costly: false,
  input: z.object({
    partInstanceId: z.string().min(1).max(64),
    field: sensorFieldSchema,
    curve: sensorCurveSchema.nullable(),
    dayLengthSec: z.number().positive().max(86400).optional(),
  }),
  execute(project, input) {
    if (!project.parts.some((p) => p.id === input.partInstanceId)) {
      throw new CommandError(`No part "${input.partInstanceId}".`)
    }
    const list = project.sensorCurves ?? []
    const same = (e: SensorCurveEntry) =>
      e.partInstanceId === input.partInstanceId && e.field === input.field
    const prev = list.find(same) ?? null
    const rest = list.filter((e) => !same(e))
    const entry: SensorCurveEntry | null = input.curve
      ? {
          partInstanceId: input.partInstanceId,
          field: input.field,
          curve: input.curve,
          dayLengthSec: input.dayLengthSec ?? prev?.dayLengthSec ?? 86400,
        }
      : null
    const nextList = entry ? [...rest, entry] : rest
    const next = { ...project }
    if (nextList.length > 0) next.sensorCurves = nextList
    else delete next.sensorCurves
    return {
      project: next,
      output: { entry },
      inverse: {
        name: 'set_sensor_curve',
        input: prev
          ? { ...prev }
          : { partInstanceId: input.partInstanceId, field: input.field, curve: null },
      },
    }
  },
})
