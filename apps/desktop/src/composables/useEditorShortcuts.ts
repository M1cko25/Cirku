import { onBeforeUnmount, onMounted } from 'vue'
import { usePlatform } from '@cirku/ui'
import {
  copySelection,
  deleteSelection,
  duplicateSelection,
  pasteClipboard,
} from '@/services/selectionCommands'
import { isTypingTarget, resolveToolShortcut } from '@/services/shortcutGating'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useOnboardingStore } from '@/stores/onboarding'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useSimulationStore } from '@/stores/simulation'

const isEditableTarget = isTypingTarget

export function useEditorShortcuts() {
  const platform = usePlatform()
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const compilerStore = useCompilerStore()
  const filesStore = useProjectFilesStore()
  const simStore = useSimulationStore()
  const onboardingStore = useOnboardingStore()

  function hasBlockingModal(): boolean {
    return Boolean(
      filesStore.unsavedPrompt ||
      filesStore.recoveryPrompt ||
      filesStore.openError ||
      filesStore.newProjectOpen ||
      onboardingStore.feedbackOpen ||
      onboardingStore.tourStep === -1 ||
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
        filesStore.openNewProjectDialog()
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
      if (editorStore.drawingHose) {
        event.preventDefault()
        editorStore.stopDrawingHose()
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
        if (editorStore.selectedWaterItemId !== null || editorStore.selectedHoseId !== null) {
          event.preventDefault()
          editorStore.selectWaterItem(null)
          return
        }
        if (editorStore.selectedFireItemId !== null) {
          event.preventDefault()
          editorStore.selectFireItem(null)
          return
        }
        if (editorStore.selectedPartIds.length > 0) {
          event.preventDefault()
          editorStore.clearPartSelection()
          return
        }
        if (editorStore.activeTool === 'wire' || editorStore.activeTool === 'hand') {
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

    // Ctrl+A selects every part (the browser's own select-all is not wanted in the editor).
    if (mod && !event.shiftKey && !event.altKey && key === 'a') {
      event.preventDefault()
      editorStore.selectAllParts(projectStore.project.parts.map((p) => p.id))
      return
    }

    // Duplicate the selection (Ctrl+D / Cmd+D), 2 cm to the side, wires between the parts too.
    if (mod && !event.shiftKey && !event.altKey && key === 'd') {
      if (simStore.isEditingLocked) return
      if (editorStore.selectedPartIds.length > 0) {
        event.preventDefault()
        duplicateSelection(projectStore, editorStore)
      }
      return
    }

    // Ctrl+C / Ctrl+V copy and paste the selection inside the app (one undo step).
    if (mod && !event.shiftKey && !event.altKey && key === 'c') {
      if (copySelection(projectStore, editorStore)) event.preventDefault()
      return
    }
    if (mod && !event.shiftKey && !event.altKey && key === 'v') {
      if (simStore.isEditingLocked) return
      if (pasteClipboard(projectStore, editorStore)) event.preventDefault()
      return
    }

    if (mod || event.altKey) return

    // F focuses the selection; Home goes to the Home view (camera moves stay active while running!).
    if (key === 'f') {
      const selected = projectStore.project.parts.filter((p) =>
        editorStore.selectedPartIds.includes(p.id),
      )
      if (selected.length > 0) {
        event.preventDefault()
        const n = selected.length
        editorStore.requestCameraFocus([
          selected.reduce((sum, p) => sum + p.transform.position[0], 0) / n,
          selected.reduce((sum, p) => sum + p.transform.position[1], 0) / n,
          selected.reduce((sum, p) => sum + p.transform.position[2], 0) / n,
        ])
      }
      return
    }

    if (event.key === 'Home') {
      event.preventDefault()
      editorStore.requestCameraHome()
      return
    }

    // Tool shortcuts: H Hand, V Select, G Move, R Rotate (with a selection), W Wire. Hand and
    // Select also work while running; the rest lock with the simulation.
    const tool = resolveToolShortcut(event.key, {
      typing: isEditableTarget(event.target),
      mod,
      alt: event.altKey,
      locked: simStore.isEditingLocked,
      hasSelection: editorStore.selectedPartIds.length > 0,
    })
    if (tool) {
      event.preventDefault()
      editorStore.setActiveTool(tool)
      return
    }

    // All remaining shortcuts mutate — locked while running/paused.
    if (simStore.isEditingLocked) return

    if (event.key === 'Backspace' && editorStore.draftWire) {
      event.preventDefault()
      editorStore.popDraftWireBend()
      return
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      // A picked bend handle goes first: Delete removes that bend, not the wire.
      const bendIndex = editorStore.selectedWireBendIndex
      const bendWire = projectStore.project.wires.find((w) => w.id === editorStore.selectedWireId)
      if (bendWire && bendIndex !== null && bendIndex < (bendWire.bends3d ?? []).length) {
        event.preventDefault()
        const bends3d = (bendWire.bends3d ?? []).filter((_, i) => i !== bendIndex)
        projectStore.run('update_wire', {
          id: bendWire.id,
          bends3d,
          bends: bends3d.map(([x, , z]) => [
            Math.round(x * 10000) / 10,
            Math.round(z * 10000) / 10,
          ]),
        })
        editorStore.selectWireBend(null)
        return
      }
      if (editorStore.selectedWireId) {
        event.preventDefault()
        const id = editorStore.selectedWireId
        projectStore.run('remove_wire', { id })
        editorStore.selectWire(null)
        return
      }
      if (editorStore.selectedHoseId) {
        event.preventDefault()
        projectStore.run('remove_hose', { id: editorStore.selectedHoseId })
        editorStore.selectHose(null)
        return
      }
      if (editorStore.selectedWaterItemId) {
        event.preventDefault()
        projectStore.run('remove_water_item', { id: editorStore.selectedWaterItemId })
        editorStore.selectWaterItem(null)
        return
      }
      if (editorStore.selectedFireItemId) {
        event.preventDefault()
        projectStore.run('remove_fire_item', { id: editorStore.selectedFireItemId })
        editorStore.selectFireItem(null)
        return
      }
      if (editorStore.selectedPartIds.length > 0) {
        event.preventDefault()
        deleteSelection(projectStore, editorStore)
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
