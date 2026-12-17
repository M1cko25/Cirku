import { cameraSchema, type CameraState, type ProjectDocument } from '@cirku/project-format'
import { CommandError, type Author, type Invocation } from './command'
import { diffProjects, type ChangeSummary } from './changes'
import { documentRegistry as registry } from './registry'

interface HistoryEntry {
  /** The call as made (used by redo). */
  invocation: Invocation
  /** The call that undoes it. */
  inverse: Invocation
  /** Revision id before this change ran. */
  beforeRev: number
  /** Revision id after this change ran. */
  afterRev: number
  author: Author
}

export interface RunResult<O = unknown> {
  output: O
  /** What the command changed, by id. Empty for read-only commands. */
  changes: ChangeSummary
  /** True when the call went onto the undo stack as one step. */
  undoable: boolean
}

export interface HistoryItem {
  name: string
  author: Author
}

export interface LoadProjectOptions {
  /** Keep the loaded project marked as having unsaved changes (e.g. crash recovery restore). */
  dirty?: boolean
}

export interface ProjectApi {
  readonly project: ProjectDocument
  run<O = unknown>(name: string, input: unknown, options?: { author?: Author }): RunResult<O>
  /** Undo stack, oldest first, with who made each change. */
  readonly history: readonly HistoryItem[]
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
  /**
   * Update a firmware source file in-place (marks project dirty without polluting scene undo,
   * since Monaco maintains its own per-file text undo stack).
   */
  setFileContent(path: string, content: string): void
  /**
   * Ensure a programmable board part has a `Device` entry and default sketch file without
   * adding a separate undo entry (called lazily when opening the Code tab or placing a board).
   */
  ensureDeviceSketch(
    partInstanceId: string,
    language: 'arduino' | 'micropython' | 'python',
    mainFile: string,
    defaultContent: string,
  ): void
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
    get history() {
      return undoStack.map((e) => ({ name: e.invocation.name, author: e.author }))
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
    setFileContent(path, content) {
      if (!path) throw new CommandError('File path must be non-empty.')
      const existing = project.files.find((f) => f.path === path)
      if (existing && existing.content === content) return
      const files = existing
        ? project.files.map((f) => (f.path === path ? { path, content } : f))
        : [...project.files, { path, content }]
      project = { ...project, files }
      currentRev = nextRev++
      notify()
    },
    ensureDeviceSketch(partInstanceId, language, mainFile, defaultContent) {
      if (!project.parts.some((p) => p.id === partInstanceId)) return
      let changed = false
      let devices = project.devices
      let files = project.files
      if (!devices.some((d) => d.partInstanceId === partInstanceId)) {
        devices = [...devices, { id: `dev-${partInstanceId}`, partInstanceId, language, mainFile }]
        changed = true
      }
      const device = devices.find((d) => d.partInstanceId === partInstanceId)!
      if (!files.some((f) => f.path === device.mainFile)) {
        files = [...files, { path: device.mainFile, content: defaultContent }]
        changed = true
      }
      if (!changed) return
      project = { ...project, devices, files }
      notify()
    },
    run(name, input, options) {
      const { def, result, input: parsedInput } = execute({ name, input })
      const before = project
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
          author: options?.author ?? 'user',
        })
        if (undoStack.length > HISTORY_LIMIT) undoStack.shift()
        redoStack = []
        notify()
      }
      return {
        output: result.output as never,
        changes: diffProjects(before, project),
        undoable: def.mutates,
      }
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
        author: entry.author,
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
