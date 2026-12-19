/** Pure rules for scrolling / dragging a number field (Phase 7.13). No DOM here. */

export type ScrubKind = 'length' | 'angle' | 'other'

export interface ScrubModifiers {
  ctrl: boolean
  shift: boolean
}

/** Millimetre fields say "mm", rotation fields say "°" or "rotat" (label or aria-label). */
export function classifyField(labelText: string): ScrubKind {
  const t = labelText.toLowerCase()
  if (t.includes('°') || t.includes('rotat')) return 'angle'
  if (t.includes('mm')) return 'length'
  return 'other'
}

/**
 * Size of one step. Lengths: 0.1 mm, Ctrl 1 mm, Shift 0.01 mm. Angles: 15°, Shift 1°.
 * Other fields keep the input's own `step` (default 1).
 */
export function scrubStep(kind: ScrubKind, mods: ScrubModifiers, inputStep = 1): number {
  if (kind === 'length') return mods.shift ? 0.01 : mods.ctrl ? 1 : 0.1
  if (kind === 'angle') return mods.shift ? 1 : 15
  return inputStep > 0 ? inputStep : 1
}

/** `current + steps * step`, rounded to kill float noise, clamped to the input's min/max. */
export function applyScrub(
  current: number,
  steps: number,
  step: number,
  min?: number,
  max?: number,
): number {
  let v = Math.round((current + steps * step) * 1000) / 1000
  if (min !== undefined && Number.isFinite(min)) v = Math.max(min, v)
  if (max !== undefined && Number.isFinite(max)) v = Math.min(max, v)
  return v
}

/** One wheel event is one step: scrolling up raises the value. 0 when there is no vertical delta. */
export function wheelSteps(deltaY: number): number {
  if (deltaY === 0) return 0
  return deltaY < 0 ? 1 : -1
}

export const DRAG_PX_PER_STEP = 8

/** Whole steps in `pixels` of drag plus what is left over (carried to the next move). */
export function dragSteps(pixels: number): { steps: number; rest: number } {
  const steps = Math.trunc(pixels / DRAG_PX_PER_STEP)
  return { steps, rest: pixels - steps * DRAG_PX_PER_STEP }
}
