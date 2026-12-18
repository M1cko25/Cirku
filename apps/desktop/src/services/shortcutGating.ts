import type { ViewportTool } from '@/types/layout'

/** True while the user types somewhere: inputs, text areas, selects, contenteditable and Monaco. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  // Monaco keeps focus in a hidden textarea, but its widgets (find box, suggest list) are divs.
  return target.closest('.monaco-editor, [role="textbox"], [role="combobox"]') !== null
}

const TOOL_KEYS: Readonly<Record<string, ViewportTool>> = {
  h: 'hand',
  v: 'select',
  g: 'move',
  r: 'rotate',
  w: 'wire',
}

/** Hand and Select only look and pick, so they stay available while the simulation runs. */
const TOOLS_ALLOWED_WHILE_LOCKED: readonly ViewportTool[] = ['hand', 'select']

/**
 * The tool a plain key press switches to, or `null` when the key must be ignored: while typing,
 * with Ctrl/Cmd/Alt held, while the simulation locks editing (Move, Rotate, Wire), or for
 * Rotate with nothing selected.
 */
export function resolveToolShortcut(
  key: string,
  state: {
    typing: boolean
    mod: boolean
    alt: boolean
    locked: boolean
    hasSelection: boolean
  },
): ViewportTool | null {
  if (state.typing || state.mod || state.alt) return null
  const tool = TOOL_KEYS[key.toLowerCase()]
  if (!tool) return null
  if (state.locked && !TOOLS_ALLOWED_WHILE_LOCKED.includes(tool)) return null
  if (tool === 'rotate' && !state.hasSelection) return null
  return tool
}
