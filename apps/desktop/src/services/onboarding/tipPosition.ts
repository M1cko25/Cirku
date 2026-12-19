export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

const TIP = { width: 256, height: 130, gap: 10, margin: 8 } as const

/** Top-left corner for a tip next to its target, kept inside the window. */
export function tipPosition(
  target: Rect,
  side: 'right' | 'left' | 'bottom' | 'top',
  viewport: { width: number; height: number },
): { left: number; top: number } {
  let left: number
  let top: number
  if (side === 'right') {
    left = target.x + target.width + TIP.gap
    top = target.y + 8
  } else if (side === 'left') {
    left = target.x - TIP.width - TIP.gap
    top = target.y + 8
  } else if (side === 'bottom') {
    left = target.x + target.width / 2 - TIP.width / 2
    top = target.y + target.height + TIP.gap
  } else {
    // "top" points at big areas (the 3D view, the bottom panel): sit inside, near the top edge.
    left = target.x + target.width / 2 - TIP.width / 2
    top = target.y + TIP.gap
  }
  const maxLeft = viewport.width - TIP.width - TIP.margin
  const maxTop = viewport.height - TIP.height - TIP.margin
  return {
    left: Math.max(TIP.margin, Math.min(maxLeft, left)),
    top: Math.max(TIP.margin, Math.min(maxTop, top)),
  }
}
