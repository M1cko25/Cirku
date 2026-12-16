import type { GraphicsLevel } from '@cirku/scene'

/** Settings → Graphics (World and Custom Parts v1, section F; step 3.10). */
export type GraphicsQualitySetting = GraphicsLevel | 'auto'

export const GRAPHICS_STORAGE_KEY = 'cirku.graphics.v1'
export const DEFAULT_GRAPHICS_SETTING: GraphicsQualitySetting = 'auto'

/** Auto steps down one level when fps stays below this… */
export const AUTO_MIN_FPS = 30
/** …for this long. */
export const AUTO_SLOW_WINDOW_MS = 5000

export const GRAPHICS_LEVEL_LABELS: Readonly<Record<GraphicsLevel, string>> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export const GRAPHICS_SETTING_OPTIONS: readonly {
  value: GraphicsQualitySetting
  label: string
  description: string
}[] = [
  {
    value: 'low',
    label: 'Low',
    description:
      'No shadows, simple lighting, lower resolution on high-DPI screens, fewer grid lines, less detail on far parts, 30 fps cap.',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Soft sun shadows, normal resolution, 60 fps cap.',
  },
  { value: 'high', label: 'High', description: 'Everything on, no frame cap.' },
  {
    value: 'auto',
    label: 'Auto',
    description:
      'Starts at High and steps down one level if the frame rate stays under 30 fps for 5 seconds.',
  },
]

export function isGraphicsSetting(value: unknown): value is GraphicsQualitySetting {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'auto'
}

export function loadGraphicsSetting(
  storage: Pick<Storage, 'getItem'> | null,
): GraphicsQualitySetting {
  try {
    const raw = storage?.getItem(GRAPHICS_STORAGE_KEY)
    if (!raw) return DEFAULT_GRAPHICS_SETTING
    const parsed: unknown = JSON.parse(raw)
    const value = (parsed as { quality?: unknown } | null)?.quality
    return isGraphicsSetting(value) ? value : DEFAULT_GRAPHICS_SETTING
  } catch {
    return DEFAULT_GRAPHICS_SETTING
  }
}

export function saveGraphicsSetting(
  storage: Pick<Storage, 'setItem'> | null,
  quality: GraphicsQualitySetting,
): void {
  try {
    storage?.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify({ quality }))
  } catch {
    // Storage full or blocked: the setting just isn't remembered.
  }
}

export function stepDown(level: GraphicsLevel): GraphicsLevel | null {
  return level === 'high' ? 'medium' : level === 'medium' ? 'low' : null
}

/**
 * Auto quality: feed it fps samples; it reports a step down once the frame rate has stayed under
 * `AUTO_MIN_FPS` for `AUTO_SLOW_WINDOW_MS`. Any sample at or above the threshold resets the window.
 * Pure (time is passed in) so it is unit-testable.
 */
export class AutoQualityController {
  #level: GraphicsLevel
  #slowSinceMs: number | null = null

  constructor(start: GraphicsLevel = 'high') {
    this.#level = start
  }

  get level(): GraphicsLevel {
    return this.#level
  }

  /** Reset to a level (setting changed, Undo) and restart the slow window. */
  reset(level: GraphicsLevel) {
    this.#level = level
    this.#slowSinceMs = null
  }

  /** Returns the new level when Auto steps down on this sample, otherwise `null`. */
  sample(fps: number, nowMs: number): GraphicsLevel | null {
    if (!Number.isFinite(fps)) return null
    if (fps >= AUTO_MIN_FPS) {
      this.#slowSinceMs = null
      return null
    }
    if (this.#slowSinceMs === null) {
      this.#slowSinceMs = nowMs
      return null
    }
    if (nowMs - this.#slowSinceMs < AUTO_SLOW_WINDOW_MS) return null
    const next = stepDown(this.#level)
    this.#slowSinceMs = null
    if (!next) return null
    this.#level = next
    return next
  }
}
