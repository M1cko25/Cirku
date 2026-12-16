import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { createEmptyProject, type CameraState, type ProjectDocument } from '@cirku/project-format'
import { createProjectApi, type LoadProjectOptions } from '@cirku/project-api'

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
])

/**
 * The open project. Every change goes through the Project API (step 1.5), so the UI, undo/redo,
 * the assistant and MCP share one path. Components read `project` and call `run`.
 */
export const useProjectStore = defineStore('project', () => {
  const api = createProjectApi(newProject())
  const project = shallowRef<ProjectDocument>(api.project)
  const version = shallowRef(0)
  api.subscribe((next) => {
    project.value = next
    version.value++
  })

  const canUndo = computed(() => (version.value, api.canUndo))
  const canRedo = computed(() => (version.value, api.canRedo))
  const isDirty = computed(() => (version.value, api.isDirty))
  /** A shared project opened read-only (step 4.5): only World panel changes are allowed. */
  const readOnly = shallowRef(false)

  function run<O = unknown>(name: string, input: unknown): O | undefined {
    if (readOnly.value && !READ_ONLY_COMMANDS.has(name)) return undefined
    return api.run<O>(name, input).output
  }

  return {
    project,
    version: computed(() => version.value),
    canUndo,
    canRedo,
    isDirty,
    readOnly,
    setReadOnly: (value: boolean) => (readOnly.value = value),
    run,
    undo: () => api.undo(),
    redo: () => api.redo(),
    markSaved: () => api.markSaved(),
    setCamera: (camera: CameraState) => api.setCamera(camera),
    setFileContent: (path: string, content: string) => {
      if (!readOnly.value) api.setFileContent(path, content)
    },
    ensureDeviceSketch: (
      partInstanceId: string,
      language: 'arduino' | 'micropython' | 'python',
      mainFile: string,
      defaultContent: string,
    ) => api.ensureDeviceSketch(partInstanceId, language, mainFile, defaultContent),
    load: (doc: ProjectDocument, options?: LoadProjectOptions) => api.load(doc, options),
    reset: (name?: string) => api.load(newProject(name)),
  }
})
