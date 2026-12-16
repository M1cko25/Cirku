import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { GRAPHICS_PROFILES } from '@cirku/scene'
import { GRAPHICS_STORAGE_KEY } from '@/services/graphicsQuality'
import { AUTO_NOTE_VISIBLE_MS, useGraphicsStore } from './graphics'

function slowFor(store: ReturnType<typeof useGraphicsStore>, startMs: number, endMs: number) {
  for (let t = startMs; t <= endMs; t += 500) store.reportFps(20, t)
}

describe('graphics store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.removeItem(GRAPHICS_STORAGE_KEY)
    setActivePinia(createPinia())
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts on Auto at High', () => {
    const graphics = useGraphicsStore()
    expect(graphics.setting).toBe('auto')
    expect(graphics.level).toBe('high')
    expect(graphics.label).toBe('Auto (High)')
    expect(graphics.profile).toBe(GRAPHICS_PROFILES.high)
  })

  it('Auto steps down with a note, and Undo restores and holds the level', () => {
    const graphics = useGraphicsStore()
    slowFor(graphics, 0, 5000)
    expect(graphics.level).toBe('medium')
    expect(graphics.noteText).toBe('Switched to Medium graphics for speed')

    graphics.undoAutoStep()
    expect(graphics.level).toBe('high')
    expect(graphics.noteText).toBeNull()
    expect(graphics.autoHeld).toBe(true)

    slowFor(graphics, 6000, 20_000)
    expect(graphics.level).toBe('high')
  })

  it('hides the note after a while', () => {
    const graphics = useGraphicsStore()
    slowFor(graphics, 0, 5000)
    expect(graphics.noteText).not.toBeNull()
    vi.advanceTimersByTime(AUTO_NOTE_VISIBLE_MS)
    expect(graphics.noteText).toBeNull()
    expect(graphics.level).toBe('medium')
  })

  it('does not step down while the page is hidden or on a fixed level', () => {
    const graphics = useGraphicsStore()
    for (let t = 0; t <= 10_000; t += 500) graphics.reportFps(5, t, false)
    expect(graphics.level).toBe('high')

    graphics.setSetting('high')
    slowFor(graphics, 0, 10_000)
    expect(graphics.level).toBe('high')
    expect(localStorage.getItem(GRAPHICS_STORAGE_KEY)).toBe('{"quality":"high"}')
  })

  it('a fixed setting picks its profile', () => {
    const graphics = useGraphicsStore()
    graphics.setSetting('low')
    expect(graphics.level).toBe('low')
    expect(graphics.profile.shadows).toBe(false)
    expect(graphics.label).toBe('Low')
  })
})

describe('graphics never reaches the simulation', () => {
  it('the simulation store does not read graphics settings', async () => {
    const { default: source } = (await import('./simulation.ts?raw')) as { default: string }
    expect(source).not.toMatch(/graphics/i)
  })
})
