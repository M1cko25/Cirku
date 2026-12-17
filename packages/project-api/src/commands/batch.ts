import { z } from 'zod'
import type { ProjectDocument } from '@cirku/project-format'
import { CommandError, defineCommand, type CommandDef, type Invocation } from '../command'

type Lookup = (name: string) => CommandDef | undefined
let lookup: Lookup = () => undefined

/** Called once by the registry so `batch` can find the other document commands. */
export function bindBatchLookup(fn: Lookup): void {
  lookup = fn
}

/** Runs the steps in order on `project`; returns the new document and the inverse steps in undo order. */
export function runSteps(project: ProjectDocument, steps: readonly Invocation[]) {
  let current = project
  const inverses: Invocation[] = []
  for (const step of steps) {
    const def = lookup(step.name)
    if (!def) throw new CommandError(`Unknown command "${step.name}" in batch.`)
    if (!def.mutates) throw new CommandError(`Only changing commands can be batched: ${step.name}.`)
    const parsed = def.input.safeParse(step.input)
    if (!parsed.success) {
      throw new CommandError(
        `Invalid input for ${def.name}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      )
    }
    const result = def.execute(current, parsed.data)
    current = result.project
    if (result.inverse) inverses.unshift(result.inverse)
  }
  return { project: current, inverses }
}

export const batch = defineCommand({
  name: 'batch',
  description:
    'Run several changing commands as ONE undoable step, in order (for example add a board, a resistor and an LED, then wire them). If any step fails, nothing changes. Steps are {name, input} using the other command names.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    steps: z
      .array(z.object({ name: z.string().min(1), input: z.unknown() }))
      .min(1)
      .max(200),
  }),
  output: z.object({ stepCount: z.number().int() }),
  execute(project, { steps }) {
    const { project: next, inverses } = runSteps(project, steps)
    return {
      project: next,
      output: { stepCount: steps.length },
      inverse: { name: 'batch', input: { steps: inverses } },
    }
  },
})
