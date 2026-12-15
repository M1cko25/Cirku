import { onBeforeUnmount, onMounted } from 'vue'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function useEditorShortcuts() {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()

  function onKeyDown(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()

    // Esc cancels placement first, then exits fullscreen, then deselects.
    if (event.key === 'Escape') {
      if (editorStore.placing) {
        event.preventDefault()
        editorStore.cancelPlacing()
        return
      }
      if (!isEditableTarget(event.target)) {
        if (editorStore.fullscreen) {
          event.preventDefault()
          editorStore.exitFullscreen()
          return
        }
        if (editorStore.selectedPartId !== null) {
          event.preventDefault()
          editorStore.selectPart(null)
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

    // Undo / Redo (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y)
    if (mod && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) projectStore.redo()
      else projectStore.undo()
      return
    }
    if (mod && key === 'y') {
      event.preventDefault()
      projectStore.redo()
      return
    }

    if (mod || event.altKey) return

    // Tool shortcuts: V Select, G Move, R Rotate (when a part is selected).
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

    // F focuses the selected part; H goes to Home view.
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

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (editorStore.selectedPartId) {
        event.preventDefault()
        const id = editorStore.selectedPartId
        projectStore.run('remove_part', { id })
        editorStore.selectPart(null)
      }
    }
  }

  onMounted(() => window.addEventListener('keydown', onKeyDown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))
}
