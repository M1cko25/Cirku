import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { createEmptyProject, type CameraState, type ProjectDocument } from '@cirku/project-format'
import { createProjectApi, type LoadProjectOptions } from '@cirku/project-api'

function newProject(name?: string): ProjectDocument {
  return createEmptyProject({ id: crypto.randomUUID(), name, now: new Date().toISOString() })
}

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

  return {
    project,
    version: computed(() => version.value),
    canUndo,
    canRedo,
    isDirty,
    run: <O = unknown>(name: string, input: unknown) => api.run<O>(name, input).output,
    undo: () => api.undo(),
    redo: () => api.redo(),
    markSaved: () => api.markSaved(),
    setCamera: (camera: CameraState) => api.setCamera(camera),
    setFileContent: (path: string, content: string) => api.setFileContent(path, content),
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
