import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LAYOUT,
  LAYOUT_BOUNDS,
  LAYOUT_STORAGE_KEY,
  clampLayout,
  loadLayoutPreferences,
  saveLayoutPreferences,
} from './layoutStorage'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k)
    },
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}

describe('layoutStorage', () => {
  it('returns defaults when storage is empty or malformed', () => {
    const storage = memoryStorage()
    expect(loadLayoutPreferences(storage)).toEqual(DEFAULT_LAYOUT)

    storage.setItem(LAYOUT_STORAGE_KEY, '{not-json')
    expect(loadLayoutPreferences(storage)).toEqual(DEFAULT_LAYOUT)

    storage.setItem(LAYOUT_STORAGE_KEY, 'null')
    expect(loadLayoutPreferences(storage)).toEqual(DEFAULT_LAYOUT)
  })

  it('clamps out-of-range sizes and rejects unknown tabs', () => {
    const clamped = clampLayout({
      leftWidth: 9999,
      rightWidth: 10,
      bottomHeight: -50,
      activeLeftTab: 'unknown-tab' as never,
      activeBottomTab: 'console' as never,
    })
    expect(clamped.leftWidth).toBe(LAYOUT_BOUNDS.leftMax)
    expect(clamped.rightWidth).toBe(LAYOUT_BOUNDS.rightMin)
    expect(clamped.bottomHeight).toBe(LAYOUT_BOUNDS.bottomMin)
    expect(clamped.activeLeftTab).toBe('parts')
    expect(clamped.activeBottomTab).toBe(DEFAULT_LAYOUT.activeBottomTab)
    expect(clampLayout({ activeBottomTab: 'plotter' }).activeBottomTab).toBe('plotter')

    const withWorld = clampLayout({ activeLeftTab: 'world' })
    expect(withWorld.activeLeftTab).toBe('world')
  })

  it('saves and reloads valid layout preferences', () => {
    const storage = memoryStorage()
    const custom = {
      ...DEFAULT_LAYOUT,
      leftWidth: 320,
      leftCollapsed: true,
      rightWidth: 260,
      bottomHeight: 240,
      bottomCollapsed: false,
      activeLeftTab: 'scene' as const,
      activeBottomTab: 'problems' as const,
    }
    saveLayoutPreferences(custom, storage)
    expect(loadLayoutPreferences(storage)).toEqual(custom)
  })
})
