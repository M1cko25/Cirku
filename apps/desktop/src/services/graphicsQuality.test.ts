import { describe, expect, it } from 'vitest'
import {
  AUTO_SLOW_WINDOW_MS,
  AutoQualityController,
  DEFAULT_GRAPHICS_SETTING,
  GRAPHICS_STORAGE_KEY,
  loadGraphicsSetting,
  saveGraphicsSetting,
  stepDown,
} from './graphicsQuality'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  }
}

describe('graphics quality setting', () => {
  it('defaults to Auto and round-trips through storage', () => {
    const storage = memoryStorage()
    expect(DEFAULT_GRAPHICS_SETTING).toBe('auto')
    expect(loadGraphicsSetting(storage)).toBe('auto')
    saveGraphicsSetting(storage, 'low')
    expect(storage.data.get(GRAPHICS_STORAGE_KEY)).toBe('{"quality":"low"}')
    expect(loadGraphicsSetting(storage)).toBe('low')
  })

  it('falls back to Auto on bad stored values', () => {
    expect(
      loadGraphicsSetting(memoryStorage({ [GRAPHICS_STORAGE_KEY]: '{"quality":"ultra"}' })),
    ).toBe('auto')
    expect(loadGraphicsSetting(memoryStorage({ [GRAPHICS_STORAGE_KEY]: 'not json' }))).toBe('auto')
    expect(loadGraphicsSetting(null)).toBe('auto')
  })

  it('steps down High → Medium → Low and stops', () => {
    expect(stepDown('high')).toBe('medium')
    expect(stepDown('medium')).toBe('low')
    expect(stepDown('low')).toBeNull()
  })
})

describe('AutoQualityController', () => {
  it('steps down only after fps stays under 30 for 5 seconds', () => {
    const auto = new AutoQualityController('high')
    expect(auto.sample(20, 0)).toBeNull()
    expect(auto.sample(20, 2500)).toBeNull()
    expect(auto.sample(20, AUTO_SLOW_WINDOW_MS - 1)).toBeNull()
    expect(auto.sample(20, AUTO_SLOW_WINDOW_MS)).toBe('medium')
    expect(auto.level).toBe('medium')
  })

  it('restarts the window when a fast sample arrives', () => {
    const auto = new AutoQualityController('high')
    auto.sample(20, 0)
    auto.sample(45, 3000)
    expect(auto.sample(20, 5000)).toBeNull()
    expect(auto.sample(20, 9999)).toBeNull()
    expect(auto.sample(20, 10_000)).toBe('medium')
  })

  it('needs a fresh 5 s window for each further step and never goes below Low', () => {
    const auto = new AutoQualityController('high')
    auto.sample(10, 0)
    expect(auto.sample(10, 5000)).toBe('medium')
    expect(auto.sample(10, 6000)).toBeNull()
    expect(auto.sample(10, 11_000)).toBe('low')
    auto.sample(10, 12_000)
    expect(auto.sample(10, 20_000)).toBeNull()
    expect(auto.level).toBe('low')
  })

  it('ignores non-finite samples and resets', () => {
    const auto = new AutoQualityController('high')
    expect(auto.sample(Number.NaN, 0)).toBeNull()
    auto.sample(10, 0)
    auto.reset('medium')
    expect(auto.sample(10, 5000)).toBeNull()
    expect(auto.level).toBe('medium')
  })
})
