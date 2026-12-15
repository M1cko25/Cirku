import type { ProjectDocument } from '@cirku/project-format'
import { CommandError, type Invocation } from './command'
import { registry } from './registry'

interface HistoryEntry {
  /** The call as made (used by redo). */
  invocation: Invocation
  /** The call that undoes it. */
  inverse: Invocation
}

export interface RunResult<O = unknown> {
  output: O
}

export interface ProjectApi {
  readonly project: ProjectDocument
  run<O = unknown>(name: string, input: unknown): RunResult<O>
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Replace the whole document (open a file) and clear history. */
  load(project: ProjectDocument): void
  /** Called after every change with the new document. Returns an unsubscribe function. */
  subscribe(listener: (project: ProjectDocument) => void): () => void
}

const HISTORY_LIMIT = 200

export function createProjectApi(initial: ProjectDocument): ProjectApi {
  let project = initial
  let undoStack: HistoryEntry[] = []
  let redoStack: HistoryEntry[] = []
  const listeners = new Set<(p: ProjectDocument) => void>()

  const notify = () => listeners.forEach((l) => l(project))

  function execute(invocation: Invocation) {
    const def = registry.get(invocation.name)
    if (!def) throw new CommandError(`Unknown command "${invocation.name}".`)
    const parsed = def.input.safeParse(invocation.input)
    if (!parsed.success) {
      throw new CommandError(
        `Invalid input for ${def.name}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      )
    }
    const result = def.execute(project, parsed.data)
    if (def.mutates && !result.inverse) {
      throw new CommandError(`${def.name} changes the project but has no inverse.`)
    }
    return { def, result, input: parsed.data }
  }

  return {
    get project() {
      return project
    },
    get canUndo() {
      return undoStack.length > 0
    },
    get canRedo() {
      return redoStack.length > 0
    },
    run(name, input) {
      const { def, result, input: parsedInput } = execute({ name, input })
      if (def.mutates) {
        project = result.project
        undoStack.push({ invocation: { name, input: parsedInput }, inverse: result.inverse! })
        if (undoStack.length > HISTORY_LIMIT) undoStack.shift()
        redoStack = []
        notify()
      }
      return { output: result.output as never }
    },
    undo() {
      const entry = undoStack.pop()
      if (!entry) return false
      project = execute(entry.inverse).result.project
      redoStack.push(entry)
      notify()
      return true
    },
    redo() {
      const entry = redoStack.pop()
      if (!entry) return false
      const { result } = execute(entry.invocation)
      project = result.project
      undoStack.push({ invocation: entry.invocation, inverse: result.inverse! })
      notify()
      return true
    },
    load(next) {
      project = next
      undoStack = []
      redoStack = []
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
