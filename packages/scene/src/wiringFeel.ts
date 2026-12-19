import {
  breadboardHoleToWorld,
  explainBreadboardSnap,
  getBreadboardGrid,
  type BreadboardSnapExplanation,
  type BreadboardSnapMatch,
  type PlacedBreadboardRef,
} from './breadboardSnap'

/**
 * Wiring feel (step 7.12, Phase 7 UI v1 section C): the magnet range is measured on screen, so
 * snapping is as easy zoomed out as it is precise zoomed in, and the snap preview says what will
 * happen before the user lets go. Pure maths, no Three.js, no DOM.
 */

/** How close (in screen pixels) the cursor must be for a pin or hole to attract it. */
export const SNAP_MAGNET_PX = 12
/** With Alt held snapping is off: only a pin right under the cursor counts. */
export const SNAP_OFF_PX = 3
/** Magnet range never goes below 1.5 mm (tiny when zoomed in) or above one 3-pitch search. */
const MIN_MAGNET_M = 0.0015
const MAX_MAGNET_M = 0.0076

/** Metres covered by one screen pixel at `distanceM` from a perspective camera. */
export function metresPerPixel(
  distanceM: number,
  fovDeg: number,
  viewportHeightPx: number,
): number {
  if (viewportHeightPx <= 0 || distanceM <= 0) return MIN_MAGNET_M / SNAP_MAGNET_PX
  return (2 * distanceM * Math.tan((fovDeg * Math.PI) / 360)) / viewportHeightPx
}

/** World-space magnet radius for about 12 screen pixels at that distance. */
export function magnetRadiusM(distanceM: number, fovDeg: number, viewportHeightPx: number): number {
  const r = SNAP_MAGNET_PX * metresPerPixel(distanceM, fovDeg, viewportHeightPx)
  return Math.min(MAX_MAGNET_M, Math.max(MIN_MAGNET_M, r))
}

/** Screen radius for picking a pin: 12 px, 3 px with Alt (snapping off). */
export function pinPickRadiusPx(altHeld: boolean): number {
  return altHeld ? SNAP_OFF_PX : SNAP_MAGNET_PX
}

export interface SnapPreview {
  /** green = will snap; amber = snaps but would short, or only some pins line up. */
  readonly tone: 'ok' | 'warn'
  readonly text: string
}

/** What the snap chip shows for a breadboard snap explanation. */
export function snapPreviewOf(explanation: BreadboardSnapExplanation | null): SnapPreview | null {
  if (!explanation) return null
  return { tone: explanation.state === 'ok' ? 'ok' : 'warn', text: explanation.reason }
}

export { explainBreadboardSnap }

/** The pins slide into the holes over this long after release (Phase 7 UI v1, section C). */
export const SEAT_SLIDE_MS = 120
/** While dragging over holes the part hovers this far above its seat so the slide-in is visible. */
export const SEAT_LIFT_M = 0.003

/** Height above the seat `elapsedMs` into the slide-in: 3 mm lift easing to 0 (ease-out cubic). */
export function seatLiftAt(elapsedMs: number, durationMs = SEAT_SLIDE_MS): number {
  if (durationMs <= 0 || elapsedMs >= durationMs) return 0
  const t = Math.max(0, elapsedMs) / durationMs
  return SEAT_LIFT_M * (1 - t) ** 3
}

/**
 * World positions of the holes a snap will fill, for the green/amber glow on the target holes.
 * Pure: the scene turns each one into a small disc.
 */
export function snapHoleWorldPositions(
  match: BreadboardSnapMatch | null,
  breadboards: readonly PlacedBreadboardRef[],
): [number, number, number][] {
  if (!match) return []
  const bb = breadboards.find((b) => b.id === match.breadboardId)
  const grid = bb ? getBreadboardGrid(bb.partId) : null
  if (!bb || !grid) return []
  const out: [number, number, number][] = []
  for (const c of match.contacts) {
    const hole = grid.holes.find((h) => h.holeId === c.holeId)
    if (hole) out.push(breadboardHoleToWorld(bb, hole))
  }
  return out
}
