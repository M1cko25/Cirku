import type { BottomTab, LayoutPreferences, LeftTab } from '@/types/layout'

export const LAYOUT_STORAGE_KEY = 'cirku.editor.layout.v1'

export const LAYOUT_BOUNDS = {
  leftMin: 200,
  leftMax: 460,
  rightMin: 220,
  rightMax: 460,
  bottomMin: 120,
  bottomMax: 420,
} as const

export const DEFAULT_LAYOUT: LayoutPreferences = {
  leftWidth: 280,
  leftCollapsed: false,
  rightWidth: 300,
  rightCollapsed: false,
  bottomHeight: 200,
  bottomCollapsed: true,
  activeLeftTab: 'parts',
  activeBottomTab: 'serial',
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.round(Math.min(max, Math.max(min, value)))
}

function isLeftTab(value: unknown): value is LeftTab {
  return (
    value === 'parts' ||
    value === 'scene' ||
    value === 'world' ||
    value === 'network' ||
    value === 'market'
  )
}

function isBottomTab(value: unknown): value is BottomTab {
  return (
    value === 'code' ||
    value === 'serial' ||
    value === 'camera' ||
    value === 'plotter' ||
    value === 'network' ||
    value === 'terminal' ||
    value === 'problems'
  )
}

export function clampLayout(partial: Partial<LayoutPreferences>): LayoutPreferences {
  return {
    leftWidth: clamp(
      typeof partial.leftWidth === 'number' ? partial.leftWidth : DEFAULT_LAYOUT.leftWidth,
      LAYOUT_BOUNDS.leftMin,
      LAYOUT_BOUNDS.leftMax,
    ),
    leftCollapsed:
      typeof partial.leftCollapsed === 'boolean'
        ? partial.leftCollapsed
        : DEFAULT_LAYOUT.leftCollapsed,
    rightWidth: clamp(
      typeof partial.rightWidth === 'number' ? partial.rightWidth : DEFAULT_LAYOUT.rightWidth,
      LAYOUT_BOUNDS.rightMin,
      LAYOUT_BOUNDS.rightMax,
    ),
    rightCollapsed:
      typeof partial.rightCollapsed === 'boolean'
        ? partial.rightCollapsed
        : DEFAULT_LAYOUT.rightCollapsed,
    bottomHeight: clamp(
      typeof partial.bottomHeight === 'number' ? partial.bottomHeight : DEFAULT_LAYOUT.bottomHeight,
      LAYOUT_BOUNDS.bottomMin,
      LAYOUT_BOUNDS.bottomMax,
    ),
    bottomCollapsed:
      typeof partial.bottomCollapsed === 'boolean'
        ? partial.bottomCollapsed
        : DEFAULT_LAYOUT.bottomCollapsed,
    activeLeftTab: isLeftTab(partial.activeLeftTab)
      ? partial.activeLeftTab
      : DEFAULT_LAYOUT.activeLeftTab,
    activeBottomTab: isBottomTab(partial.activeBottomTab)
      ? partial.activeBottomTab
      : DEFAULT_LAYOUT.activeBottomTab,
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

export function loadLayoutPreferences(
  storage: Storage | null = defaultStorage(),
): LayoutPreferences {
  if (!storage) return { ...DEFAULT_LAYOUT }
  try {
    const raw = storage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_LAYOUT }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_LAYOUT }
    return clampLayout(parsed as Partial<LayoutPreferences>)
  } catch {
    return { ...DEFAULT_LAYOUT }
  }
}

export function saveLayoutPreferences(
  prefs: LayoutPreferences,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(clampLayout(prefs)))
  } catch {
    // Ignore storage quota or restricted-mode errors.
  }
}
