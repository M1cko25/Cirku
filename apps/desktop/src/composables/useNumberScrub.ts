import { onBeforeUnmount, watch, type Ref } from 'vue'
import {
  applyScrub,
  classifyField,
  dragSteps,
  scrubStep,
  wheelSteps,
  type ScrubModifiers,
} from '@/services/numberScrub'

export interface NumberScrubHooks {
  /** A scroll burst or a label drag begins on `input` (take the undo snapshot here). */
  onGestureStart: (input: HTMLInputElement) => void
  /** The gesture ended (wheel idle for a moment, or the pointer was released). */
  onGestureEnd: () => void
}

const WHEEL_IDLE_MS = 350
const DRAG_START_PX = 3

function numberInputIn(target: EventTarget | null, root: HTMLElement): HTMLInputElement | null {
  if (!(target instanceof HTMLElement)) return null
  const input = target.closest<HTMLInputElement>('input[type="number"]')
  return input && root.contains(input) ? input : null
}

function labelTextOf(input: HTMLInputElement): string {
  const own = input.getAttribute('aria-label')
  if (own) return own
  return input.closest('label')?.textContent ?? ''
}

function setValue(input: HTMLInputElement, steps: number, mods: ScrubModifiers) {
  const current = Number(input.value)
  const base = Number.isFinite(current) ? current : 0
  const stepAttr = Number(input.step)
  const step = scrubStep(
    classifyField(labelTextOf(input)),
    mods,
    Number.isFinite(stepAttr) ? stepAttr : 1,
  )
  const min = input.min === '' ? undefined : Number(input.min)
  const max = input.max === '' ? undefined : Number(input.max)
  const next = applyScrub(base, steps, step, min, max)
  if (next === base) return
  input.value = String(next)
  // The fields' own `change` handlers apply the value, so the preview follows live.
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Number fields under `root` change with the scroll wheel (over the field) and by dragging
 * their label sideways, Blender style (Phase 7 UI v1, section D). Ctrl = coarse, Shift = fine.
 * A scroll burst or a drag is one gesture: `onGestureStart` / `onGestureEnd` bracket it.
 */
export function useNumberScrub(root: Ref<HTMLElement | null>, hooks: NumberScrubHooks) {
  let wheelTimer: ReturnType<typeof setTimeout> | null = null
  let wheelActive = false
  let drag: {
    input: HTMLInputElement
    label: HTMLElement
    pointerId: number
    lastX: number
    rest: number
    moved: boolean
  } | null = null

  function endWheel() {
    if (wheelTimer) clearTimeout(wheelTimer)
    wheelTimer = null
    if (wheelActive) {
      wheelActive = false
      hooks.onGestureEnd()
    }
  }

  function onWheel(ev: WheelEvent) {
    const el = root.value
    const input = el ? numberInputIn(ev.target, el) : null
    if (!input || input.disabled || input.readOnly) return
    ev.preventDefault() // the page must not scroll while the pointer is over a field
    const steps = wheelSteps(ev.deltaY)
    if (steps === 0) return
    if (!wheelActive) {
      wheelActive = true
      hooks.onGestureStart(input)
    }
    setValue(input, steps, { ctrl: ev.ctrlKey, shift: ev.shiftKey })
    if (wheelTimer) clearTimeout(wheelTimer)
    wheelTimer = setTimeout(endWheel, WHEEL_IDLE_MS)
  }

  function onPointerDown(ev: PointerEvent) {
    const el = root.value
    if (!el || ev.button !== 0 || !(ev.target instanceof HTMLElement)) return
    if (ev.target.closest('input, select, textarea, button')) return
    const label = ev.target.closest<HTMLElement>('label')
    const input = label?.querySelector<HTMLInputElement>('input[type="number"]') ?? null
    if (!label || !input || input.disabled || !el.contains(label)) return
    drag = { input, label, pointerId: ev.pointerId, lastX: ev.clientX, rest: 0, moved: false }
    label.setPointerCapture?.(ev.pointerId)
  }

  function onPointerMove(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.pointerId) return
    if (!drag.moved) {
      if (Math.abs(ev.clientX - drag.lastX) < DRAG_START_PX) return
      drag.moved = true
      document.body.style.cursor = 'ew-resize'
      hooks.onGestureStart(drag.input)
    }
    const { steps, rest } = dragSteps(drag.rest + (ev.clientX - drag.lastX))
    drag.lastX = ev.clientX
    drag.rest = rest
    if (steps !== 0) setValue(drag.input, steps, { ctrl: ev.ctrlKey, shift: ev.shiftKey })
  }

  function onPointerUp(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.pointerId) return
    const finished = drag
    drag = null
    finished.label.releasePointerCapture?.(ev.pointerId)
    if (finished.moved) {
      document.body.style.cursor = ''
      hooks.onGestureEnd()
    } else {
      finished.input.focus() // a plain click on the label still focuses the field
    }
  }

  function attach(el: HTMLElement) {
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
  }

  function detach(el: HTMLElement) {
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('pointermove', onPointerMove)
    el.removeEventListener('pointerup', onPointerUp)
    el.removeEventListener('pointercancel', onPointerUp)
  }

  // The root can appear and disappear (a `v-if` dialog), so follow the ref.
  watch(
    root,
    (el, old) => {
      if (old) detach(old)
      if (el) attach(el)
    },
    { immediate: true, flush: 'post' },
  )

  onBeforeUnmount(() => {
    endWheel()
    document.body.style.cursor = ''
    if (root.value) detach(root.value)
  })
}
