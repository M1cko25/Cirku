/** Pure selection helpers shared by the 3D viewport and the editor store (Viewport Tools v1). */

/** A screen-space rectangle in canvas pixels (x/y = top-left corner). */
export interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

/** How a click or box combines with the current selection. */
export type SelectMode = 'replace' | 'add' | 'remove' | 'toggle'

/** Shift adds, Ctrl (or Cmd) removes, nothing replaces. */
export function selectModeFromModifiers(mods: {
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}): SelectMode {
  if (mods.ctrlKey || mods.metaKey) return 'remove'
  if (mods.shiftKey) return 'add'
  return 'replace'
}

/** Rectangle from two drag corners, always with positive width/height. */
export function rectFromCorners(ax: number, ay: number, bx: number, by: number): ScreenRect {
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
  }
}

export function rectsIntersect(a: ScreenRect, b: ScreenRect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  )
}

/** Smallest screen rectangle around projected points (`null` when there are none). */
export function boundsOfPoints(points: readonly { x: number; y: number }[]): ScreenRect | null {
  if (points.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  if (minX === Infinity) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Ids of the parts whose projected bounds intersect the selection box. Parts with no bounds
 * (hidden, behind the camera) are skipped. Order follows `items`.
 */
export function boxSelectHits(
  box: ScreenRect,
  items: readonly { id: string; bounds: ScreenRect | null }[],
): string[] {
  const hits: string[] = []
  for (const item of items) {
    if (item.bounds && rectsIntersect(box, item.bounds)) hits.push(item.id)
  }
  return hits
}

/**
 * Combine a click/box result with the current selection. Keeps order (first picked first) and
 * never duplicates ids.
 */
export function combineSelection(
  current: readonly string[],
  ids: readonly string[],
  mode: SelectMode,
): string[] {
  if (mode === 'replace') return [...new Set(ids)]
  if (mode === 'add') return [...new Set([...current, ...ids])]
  const set = new Set(ids)
  if (mode === 'remove') return current.filter((id) => !set.has(id))
  // toggle: ids already selected leave, the others join
  const kept = current.filter((id) => !set.has(id))
  const added = [...set].filter((id) => !current.includes(id))
  return [...kept, ...added]
}
