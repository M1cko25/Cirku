import type { Transform } from '@cirku/project-format'

/**
 * Pure layout maths for a multi-selection (Viewport Tools v1, ADR-064). Positions are part
 * origins in metres; X runs left to right and +Z points at the viewer (the "front").
 */

export type AlignMode = 'left' | 'centre' | 'right' | 'front' | 'back'
export type DistributeAxis = 'x' | 'z'

export interface LayoutPart {
  id: string
  transform: Transform
}

export interface TransformChange {
  id: string
  transform: Transform
}

const round = (n: number) => Math.round(n * 1_000_000) / 1_000_000

function withPosition(part: LayoutPart, position: [number, number, number]): TransformChange {
  return { id: part.id, transform: { ...part.transform, position } }
}

function samePosition(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

/** Centre of the box around the part origins (what the group position fields show). */
export function selectionCentre(parts: readonly LayoutPart[]): [number, number, number] | null {
  if (parts.length === 0) return null
  const mins = [Infinity, Infinity, Infinity]
  const maxs = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) {
    for (let i = 0; i < 3; i++) {
      const v = p.transform.position[i] ?? 0
      mins[i] = Math.min(mins[i] ?? v, v)
      maxs[i] = Math.max(maxs[i] ?? v, v)
    }
  }
  return [
    round(((mins[0] ?? 0) + (maxs[0] ?? 0)) / 2),
    round(((mins[1] ?? 0) + (maxs[1] ?? 0)) / 2),
    round(((mins[2] ?? 0) + (maxs[2] ?? 0)) / 2),
  ]
}

/** Align every part to the left / centre / right (X) or front / back (Z) of the group. */
export function alignParts(parts: readonly LayoutPart[], mode: AlignMode): TransformChange[] {
  if (parts.length < 2) return []
  const axis = mode === 'front' || mode === 'back' ? 2 : 0
  const values = parts.map((p) => p.transform.position[axis] ?? 0)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const target = round(
    mode === 'left' || mode === 'back'
      ? min
      : mode === 'right' || mode === 'front'
        ? max
        : (min + max) / 2,
  )
  const changes: TransformChange[] = []
  for (const part of parts) {
    const next: [number, number, number] = [...part.transform.position]
    next[axis] = target
    if (!samePosition(next, part.transform.position)) changes.push(withPosition(part, next))
  }
  return changes
}

/** The axis (X or Z) along which the parts are spread the most; X on a tie. */
export function widestAxis(parts: readonly LayoutPart[]): DistributeAxis {
  const spread = (axis: 0 | 2) => {
    const values = parts.map((p) => p.transform.position[axis] ?? 0)
    return Math.max(...values) - Math.min(...values)
  }
  return spread(2) > spread(0) ? 'z' : 'x'
}

/**
 * Space the parts evenly between the two outermost ones along `axis` (default: the widest).
 * Needs 3 or more parts; the outer two stay where they are.
 */
export function distributeEvenly(
  parts: readonly LayoutPart[],
  axis: DistributeAxis = widestAxis(parts),
): TransformChange[] {
  if (parts.length < 3) return []
  const index = axis === 'z' ? 2 : 0
  const sorted = [...parts].sort(
    (a, b) => (a.transform.position[index] ?? 0) - (b.transform.position[index] ?? 0),
  )
  const first = sorted[0]!.transform.position[index] ?? 0
  const last = sorted[sorted.length - 1]!.transform.position[index] ?? 0
  const step = (last - first) / (sorted.length - 1)
  const changes: TransformChange[] = []
  sorted.forEach((part, i) => {
    const next: [number, number, number] = [...part.transform.position]
    next[index] = round(first + step * i)
    if (!samePosition(next, part.transform.position)) changes.push(withPosition(part, next))
  })
  return changes
}

/** Move the whole group so its centre is at `target` (any axis left out stays where it is). */
export function moveGroupCentreTo(
  parts: readonly LayoutPart[],
  target: Partial<Record<'x' | 'y' | 'z', number>>,
): TransformChange[] {
  const centre = selectionCentre(parts)
  if (!centre) return []
  const delta = [
    target.x === undefined ? 0 : target.x - centre[0],
    target.y === undefined ? 0 : target.y - centre[1],
    target.z === undefined ? 0 : target.z - centre[2],
  ]
  const changes: TransformChange[] = []
  for (const part of parts) {
    const p = part.transform.position
    const next: [number, number, number] = [
      round(p[0] + (delta[0] ?? 0)),
      Math.max(0, round(p[1] + (delta[1] ?? 0))),
      round(p[2] + (delta[2] ?? 0)),
    ]
    if (!samePosition(next, p)) changes.push(withPosition(part, next))
  }
  return changes
}
