import { onBeforeUnmount, onMounted } from 'vue'
import { usePlatform } from '@cirku/ui'
import { createDuplicatePartPayload } from '@/services/partPlacement'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useSimulationStore } from '@/stores/simulation'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function useEditorShortcuts() {
  const platform = usePlatform()
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const compilerStore = useCompilerStore()
  const filesStore = useProjectFilesStore()
  const simStore = useSimulationStore()

  function hasBlockingModal(): boolean {
    return Boolean(
      filesStore.unsavedPrompt ||
      filesStore.recoveryPrompt ||
      filesStore.openError ||
      filesStore.missingRecentPrompt ||
      editorStore.diagnosticsOpen ||
      editorStore.settingsOpen ||
      editorStore.pendingModelImport ||
      editorStore.modelSetupId ||
      compilerStore.pendingCorePrompt,
    )
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && editorStore.settingsOpen && !compilerStore.activeCoreActionId) {
      event.preventDefault()
      editorStore.setSettingsOpen(false)
      return
    }
    if (hasBlockingModal()) return

    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()

    // File menu shortcuts work from anywhere in the editor.
    if (mod && !event.altKey) {
      if (key === 'n' && !event.shiftKey) {
        event.preventDefault()
        void filesStore.newProject(platform)
        return
      }
      if (key === 'o' && !event.shiftKey) {
        event.preventDefault()
        void filesStore.openProjectDialog(platform)
        return
      }
      if (key === 's') {
        event.preventDefault()
        if (
          document.activeElement instanceof HTMLElement &&
          isEditableTarget(document.activeElement)
        ) {
          document.activeElement.blur()
        }
        if (event.shiftKey) void filesStore.saveProjectAs(platform)
        else void filesStore.saveProject(platform)
        return
      }
      if (key === ',' && !event.shiftKey) {
        event.preventDefault()
        editorStore.setSettingsOpen(true)
        return
      }
      if (key === 'q' && !event.shiftKey) {
        event.preventDefault()
        void filesStore.quitApp(platform)
        return
      }
    }

    // Enter finishes drawing a walking-person path (World and Custom Parts v1 B).
    if (
      event.key === 'Enter' &&
      editorStore.drawingPathPersonId &&
      !isEditableTarget(event.target)
    ) {
      event.preventDefault()
      editorStore.stopDrawingPersonPath()
      return
    }

    // Esc cancels placement, path drawing, or draft wire first, then exits fullscreen, then deselects.
    if (event.key === 'Escape') {
      if (editorStore.drawingPathPersonId) {
        event.preventDefault()
        editorStore.stopDrawingPersonPath()
        return
      }
      if (editorStore.placing) {
        event.preventDefault()
        editorStore.cancelPlacing()
        return
      }
      if (editorStore.draftWire) {
        event.preventDefault()
        editorStore.cancelDraftWire()
        return
      }
      if (!isEditableTarget(event.target)) {
        if (editorStore.fullscreen) {
          event.preventDefault()
          editorStore.exitFullscreen()
          return
        }
        if (editorStore.selectedWireId !== null) {
          event.preventDefault()
          editorStore.selectWire(null)
          return
        }
        if (editorStore.selectedPartId !== null) {
          event.preventDefault()
          editorStore.selectPart(null)
          return
        }
        if (editorStore.activeTool === 'wire') {
          event.preventDefault()
          editorStore.setActiveTool('select')
          return
        }
      }
    }

    // While dragging a part in, R rotates the ghost 90° around the vertical axis.
    if (editorStore.placing && !mod && !event.altKey && key === 'r') {
      event.preventDefault()
      editorStore.rotatePlacing90()
      return
    }

    // Ctrl+K focuses the parts search input from anywhere.
    if (mod && key === 'k') {
      event.preventDefault()
      editorStore.requestPartsSearchFocus()
      return
    }

    if (isEditableTarget(event.target)) return

    // Undo / Redo (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y) — locked while simulation is active
    if (mod && key === 'z') {
      event.preventDefault()
      if (simStore.isEditingLocked) return
      if (event.shiftKey) projectStore.redo()
      else projectStore.undo()
      return
    }
    if (mod && key === 'y') {
      event.preventDefault()
      if (simStore.isEditingLocked) return
      projectStore.redo()
      return
    }

    // Duplicate selected part (Ctrl+D / Cmd+D), 2 cm to the side.
    if (mod && !event.shiftKey && !event.altKey && key === 'd') {
      if (simStore.isEditingLocked) return
      const selected = projectStore.project.parts.find((p) => p.id === editorStore.selectedPartId)
      if (selected) {
        event.preventDefault()
        const payload = createDuplicatePartPayload({
          source: selected,
          existingParts: projectStore.project.parts,
        })
        projectStore.run('duplicate_part', payload)
        editorStore.selectPart(payload.newId)
      }
      return
    }

    if (mod || event.altKey) return

    // F focuses the selected part; H goes to Home view (camera moves stay active while running!).
    if (key === 'f') {
      const selected = projectStore.project.parts.find((p) => p.id === editorStore.selectedPartId)
      if (selected) {
        event.preventDefault()
        editorStore.requestCameraFocus([...selected.transform.position])
      }
      return
    }

    if (key === 'h') {
      event.preventDefault()
      editorStore.requestCameraHome()
      return
    }

    // All remaining shortcuts mutate or switch editing tools — locked while running/paused.
    if (simStore.isEditingLocked) return

    // Tool shortcuts: V Select, G Move, R Rotate (when a part is selected), W Wire.
    if (key === 'v') {
      event.preventDefault()
      editorStore.setActiveTool('select')
      return
    }

    if (key === 'g') {
      event.preventDefault()
      editorStore.setActiveTool('move')
      return
    }

    if (key === 'r' && editorStore.selectedPartId !== null) {
      event.preventDefault()
      editorStore.setActiveTool('rotate')
      return
    }

    if (key === 'w') {
      event.preventDefault()
      editorStore.setActiveTool('wire')
      return
    }

    if (event.key === 'Backspace' && editorStore.draftWire) {
      event.preventDefault()
      editorStore.popDraftWireBend()
      return
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (editorStore.selectedWireId) {
        event.preventDefault()
        const id = editorStore.selectedWireId
        projectStore.run('remove_wire', { id })
        editorStore.selectWire(null)
        return
      }
      if (editorStore.selectedPartId) {
        event.preventDefault()
        const id = editorStore.selectedPartId
        projectStore.run('remove_part', { id })
        editorStore.selectPart(null)
        return
      }
      if (editorStore.selectedModelId) {
        const model = (projectStore.project.scene.models ?? []).find(
          (m) => m.id === editorStore.selectedModelId,
        )
        if (model && !model.locked) {
          event.preventDefault()
          projectStore.run('remove_model', { id: model.id })
          editorStore.selectModel(null)
        }
      }
    }
  }

  onMounted(() => window.addEventListener('keydown', onKeyDown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))
}
