import { onBeforeUnmount } from 'vue'
import { createAddPartPayload } from '@/services/partPlacement'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const DRAG_THRESHOLD_PX = 5

/**
 * Pointer-driven drag-to-place from a PartCard into the 3D viewport.
 * Avoids HTML5 native DnD quirks in WebView2 so keyboard shortcuts (R, Shift, Esc)
 * and the 3D ghost preview stay responsive throughout the drag.
 */
export function usePartDrag() {
  const editorStore = useEditorStore()
  const projectStore = useProjectStore()

  let pendingPartId: string | null = null
  let startX = 0
  let startY = 0
  let dragging = false

  function detachListeners() {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('keydown', onKeyChange)
    window.removeEventListener('keyup', onKeyChange)
    window.removeEventListener('blur', onPointerCancel)
  }

  function resetDrag() {
    detachListeners()
    pendingPartId = null
    dragging = false
  }

  function onKeyChange(event: KeyboardEvent) {
    if (event.key !== 'Shift' || !editorStore.placing) return
    editorStore.setPlacingFreeSnap(event.type === 'keydown')
  }

  function onPointerMove(event: PointerEvent) {
    if (!pendingPartId) return
    if (!dragging) {
      const dist = Math.hypot(event.clientX - startX, event.clientY - startY)
      if (dist < DRAG_THRESHOLD_PX) return
      dragging = true
      editorStore.startPlacing(pendingPartId, event.clientX, event.clientY, event.shiftKey)
      return
    }
    if (!editorStore.placing) {
      resetDrag()
      return
    }
    editorStore.updatePlacingPointer(event.clientX, event.clientY, event.shiftKey)
  }

  function onPointerUp() {
    const activePlacing = dragging ? editorStore.placing : null
    const landingPose = dragging ? editorStore.placingLandingPose : null
    const mountHit = dragging ? editorStore.placingMount : null
    resetDrag()
    if (!activePlacing) return

    if (landingPose) {
      const payload = createAddPartPayload({
        partId: activePlacing.partId,
        existingParts: projectStore.project.parts,
        position: landingPose.position,
        yawRad: landingPose.yawRad,
        rotation: landingPose.rotation,
      })
      // Over a header the board fits it plugs in (one undo step); anywhere else it is placed as is.
      const mountOn =
        mountHit?.state === 'fits' && mountHit.header
          ? { hostId: mountHit.hostId, header: mountHit.header }
          : undefined
      projectStore.run('add_part', mountOn ? { ...payload, mountOn } : payload)
      editorStore.selectPart(payload.id)
    }

    editorStore.cancelPlacing()
  }

  function onPointerCancel() {
    resetDrag()
    editorStore.cancelPlacing()
  }

  function beginPartDrag(partId: string, event: PointerEvent) {
    if (event.button !== 0) return
    resetDrag()
    pendingPartId = partId
    startX = event.clientX
    startY = event.clientY
    dragging = false
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('keydown', onKeyChange)
    window.addEventListener('keyup', onKeyChange)
    window.addEventListener('blur', onPointerCancel)
  }

  onBeforeUnmount(() => {
    resetDrag()
  })

  return {
    beginPartDrag,
  }
}
