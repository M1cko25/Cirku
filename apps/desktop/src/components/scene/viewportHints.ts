import type { ViewportTool } from '@/types/layout'

const CAMERA = 'Middle-drag or Alt+drag orbit · Right-drag pan · Scroll zoom'

/** The controls shown in the hint bar for each tool (Viewport Tools v1). */
export const TOOL_HINTS: Readonly<Record<ViewportTool, string>> = {
  hand: `Left-drag pan · Middle-drag or Alt+drag orbit · Scroll zoom`,
  select: `Click select · Drag box · Shift add · Ctrl remove · Ctrl+A all · Esc clear · ${CAMERA}`,
  move: `Drag the gizmo or a part to move the selection · Drag empty space for a box · ${CAMERA}`,
  rotate: `Drag a ring to rotate the selection · Drag empty space for a box · ${CAMERA}`,
  wire: `Click a pin to start a wire · Click a pin to finish · ${CAMERA}`,
}

export function hintForTool(tool: ViewportTool): string {
  return TOOL_HINTS[tool]
}
