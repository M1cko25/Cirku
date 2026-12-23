import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { createEmptyProject, type CameraState, type ProjectDocument } from '@cirku/project-format'
import {
  createCommandRunner,
  createProjectApi,
  type AccessMode,
  type CommandRunner,
  type LoadProjectOptions,
  type ProjectHost,
} from '@cirku/project-api'

/** Added to a cloud version's device name when it includes changes made by the assistant (6.6). */
export const AI_VERSION_SUFFIX = ' · AI edit'

/** Marks any version with AI changes (the built-in assistant or an MCP client). */
export function isAiVersion(deviceName: string | null | undefined): boolean {
  return !!deviceName && deviceName.includes(' · AI')
}

/** Version label suffix: ' · AI (Claude Code)' for an MCP client, ' · AI edit' for the assistant. */
export function aiVersionSuffix(editor: string | null): string {
  return editor ? ` · AI (${editor})` : AI_VERSION_SUFFIX
}

function newProject(name?: string): ProjectDocument {
  return createEmptyProject({ id: crypto.randomUUID(), name, now: new Date().toISOString() })
}

/** Commands a read-only shared project still accepts: the World panel (Accounts and Cloud v1 C). */
export const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  'update_environment',
  'add_zone',
  'update_zone',
  'remove_zone',
  'add_person',
  'update_person',
  'remove_person',
  'add_moving_object',
  'update_moving_object',
  'remove_moving_object',
  'add_water_item',
  'update_water_item',
  'remove_water_item',
  'set_rain',
  'add_fire_item',
  'update_fire_item',
  'remove_fire_item',
  'set_smoke_room',
])

/**
 * The open project. Every change goes through the Project API (step 1.5), so the UI, undo/redo,
 * the assistant and MCP share one path. Components read `project` and call `run`.
 */
export const useProjectStore = defineStore('project', () => {
  const api = createProjectApi(newProject())
  const project = shallowRef<ProjectDocument>(api.project)
  const version = shallowRef(0)
  /** Edits only (commands, undo/redo, code edits); not camera moves, saves or opening a file. */
  const editCount = shallowRef(0)
  api.subscribe((next) => {
    project.value = next
    version.value++
  })

  /**
   * Stable slices of the document. Camera moves (every mouse-wheel zoom step) replace `project`
   * but keep `parts`/`wires` as the same arrays, and a computed only wakes the code that reads it
   * when its value really changed. Read these in anything costly (nets, occupancy, the 3D parts
   * and wires) so zooming does not rebuild the whole scene.
   */
  const parts = computed(() => project.value.parts)
  const wires = computed(() => project.value.wires)
  const environment = computed(() => project.value.environment)
  const sceneModels = computed(() => project.value.scene.models)
  /** `{ parts, wires }`: a new object only when the parts or wires change. */
  const circuit = computed<Pick<ProjectDocument, 'parts' | 'wires'>>((prev) =>
    prev && prev.parts === parts.value && prev.wires === wires.value
      ? prev
      : { parts: parts.value, wires: wires.value },
  )

  const canUndo = computed(() => (version.value, api.canUndo))
  const canRedo = computed(() => (version.value, api.canRedo))
  const isDirty = computed(() => (version.value, api.isDirty))
  /** A shared project opened read-only (step 4.5): only World panel changes are allowed. */
  const readOnly = shallowRef(false)
  /** True once the assistant changed this project; the next cloud version is marked and clears it. */
  const aiEditedSinceSync = shallowRef(false)
  /** Name of the MCP client that made the last AI change, for the version label (ADR-060). */
  const aiEditedBy = shallowRef<string | null>(null)

  function run<O = unknown>(name: string, input: unknown): O | undefined {
    if (readOnly.value && !READ_ONLY_COMMANDS.has(name)) return undefined
    const before = api.project
    const output = api.run<O>(name, input).output
    if (api.project !== before) editCount.value++
    return output
  }

  /**
   * The command runner for the built-in assistant and the local MCP server (ADR-056): every
   * command by name with validated input and output. Document changes land in the same undo
   * history as the UI's, marked with the author. Read-only shared projects refuse changes.
   */
  function createRunner(
    host: ProjectHost,
    access: AccessMode = 'read-write',
    isLocked: () => boolean = () => false,
  ): CommandRunner {
    const inner = createCommandRunner({
      api,
      host,
      access,
      guardChange: (name) => {
        if (readOnly.value && !READ_ONLY_COMMANDS.has(name)) return 'This project is read-only.'
        if (isLocked())
          return 'Stop the simulation first: parts, wires and code are locked while it runs.'
        return null
      },
    })
    return {
      invoke: async (name, input, options) => {
        const result = await inner.invoke(name, input, options)
        if (result.undoable) editCount.value++
        if (result.undoable && options?.author === 'ai') aiEditedSinceSync.value = true
        return result
      },
    }
  }

  return {
    createRunner,
    project,
    parts,
    wires,
    environment,
    sceneModels,
    circuit,
    version: computed(() => version.value),
    editCount: computed(() => editCount.value),
    canUndo,
    canRedo,
    isDirty,
    readOnly,
    aiEditedSinceSync,
    aiEditedBy,
    setReadOnly: (value: boolean) => (readOnly.value = value),
    run,
    undo: () => {
      const changed = api.undo()
      if (changed) editCount.value++
      return changed
    },
    redo: () => {
      const changed = api.redo()
      if (changed) editCount.value++
      return changed
    },
    markSaved: () => api.markSaved(),
    setCamera: (camera: CameraState) => api.setCamera(camera),
    setFileContent: (path: string, content: string) => {
      if (readOnly.value) return
      const before = api.project
      api.setFileContent(path, content)
      if (api.project !== before) editCount.value++
    },
    ensureDeviceSketch: (
      partInstanceId: string,
      language: 'arduino' | 'micropython' | 'python',
      mainFile: string,
      defaultContent: string,
    ) => api.ensureDeviceSketch(partInstanceId, language, mainFile, defaultContent),
    load: (doc: ProjectDocument, options?: LoadProjectOptions) => {
      aiEditedSinceSync.value = false
      aiEditedBy.value = null
      return api.load(doc, options)
    },
    reset: (name?: string) => {
      aiEditedSinceSync.value = false
      aiEditedBy.value = null
      return api.load(newProject(name))
    },
  }
})
