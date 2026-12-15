import { onBeforeUnmount, ref } from 'vue'

export type ResizeAxis = 'horizontal' | 'vertical'

export interface ResizeOptions {
  axis: ResizeAxis
  /** +1 when dragging right/down increases size, -1 when dragging left/up increases size. */
  direction: 1 | -1
  getSize: () => number
  onResize: (nextSize: number) => void
}

export function useResizablePane(options: ResizeOptions) {
  const isDragging = ref(false)
  let startCoord = 0
  let startSize = 0

  function onPointerMove(event: PointerEvent) {
    if (!isDragging.value) return
    const current = options.axis === 'horizontal' ? event.clientX : event.clientY
    const delta = (current - startCoord) * options.direction
    options.onResize(startSize + delta)
  }

  function stopDrag() {
    if (!isDragging.value) return
    isDragging.value = false
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', stopDrag)
    window.removeEventListener('pointercancel', stopDrag)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    isDragging.value = true
    startCoord = options.axis === 'horizontal' ? event.clientX : event.clientY
    startSize = options.getSize()
    document.body.style.cursor = options.axis === 'horizontal' ? 'col-resize' : 'row-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stopDrag)
    window.addEventListener('pointercancel', stopDrag)
  }

  onBeforeUnmount(stopDrag)

  return { isDragging, onPointerDown }
}
