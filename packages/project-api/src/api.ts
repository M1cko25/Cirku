import { cameraSchema, type CameraState, type ProjectDocument } from '@cirku/project-format'
import { CommandError, type Invocation } from './command'
import { registry } from './registry'

interface HistoryEntry {
  /** The call as made (used by redo). */
  invocation: Invocation
  /** The call that undoes it. */
  inverse: Invocation
  /** Revision id before this change ran. */
  beforeRev: number
  /** Revision id after this change ran. */
  afterRev: number
}

export interface RunResult<O = unknown> {
  output: O
}

export interface LoadProjectOptions {
  /** Keep the loaded project marked as having unsaved changes (e.g. crash recovery restore). */
  dirty?: boolean
}

export interface ProjectApi {
  readonly project: ProjectDocument
  run<O = unknown>(name: string, input: unknown): RunResult<O>
  undo(): boolean
  redo(): boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** True when the document has unsaved edits compared with the last load or markSaved(). */
  readonly isDirty: boolean
  /** Mark the current revision as saved (used by file save). */
  markSaved(): void
  /** Persist the viewport camera in the project without polluting undo history or dirty state. */
  setCamera(camera: CameraState): void
  /** Replace the whole document (open a file) and clear history. */
  load(project: ProjectDocument, options?: LoadProjectOptions): void
  /** Called after every change with the new document. Returns an unsubscribe function. */
  subscribe(listener: (project: ProjectDocument) => void): () => void
}

const HISTORY_LIMIT = 200

export function createProjectApi(initial: ProjectDocument): ProjectApi {
  let project = initial
  let undoStack: HistoryEntry[] = []
  let redoStack: HistoryEntry[] = []
  let nextRev = 1
  let currentRev = 0
  let cleanRev = 0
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
    get isDirty() {
      return currentRev !== cleanRev
    },
    markSaved() {
      cleanRev = currentRev
      notify()
    },
    setCamera(camera) {
      const parsed = cameraSchema.safeParse(camera)
      if (!parsed.success) {
        throw new CommandError(
          `Invalid camera state: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
        )
      }
      project = {
        ...project,
        scene: {
          ...project.scene,
          camera: parsed.data,
        },
      }
      notify()
    },
    run(name, input) {
      const { def, result, input: parsedInput } = execute({ name, input })
      if (def.mutates) {
        const beforeRev = currentRev
        const afterRev = nextRev++
        project = result.project
        currentRev = afterRev
        undoStack.push({
          invocation: { name, input: parsedInput },
          inverse: result.inverse!,
          beforeRev,
          afterRev,
        })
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
      currentRev = entry.beforeRev
      redoStack.push(entry)
      notify()
      return true
    },
    redo() {
      const entry = redoStack.pop()
      if (!entry) return false
      const { result } = execute(entry.invocation)
      project = result.project
      currentRev = entry.afterRev
      undoStack.push({
        invocation: entry.invocation,
        inverse: result.inverse!,
        beforeRev: entry.beforeRev,
        afterRev: entry.afterRev,
      })
      notify()
      return true
    },
    load(next, options) {
      project = next
      undoStack = []
      redoStack = []
      currentRev = nextRev++
      cleanRev = options?.dirty ? -1 : currentRev
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
