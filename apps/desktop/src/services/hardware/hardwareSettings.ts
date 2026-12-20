/**
 * Per-PC hardware settings (ports differ per computer, so none of this goes into the .cirku file).
 */
export const HARDWARE_SETTINGS_KEY = 'cirku.hardware.v1'

export interface HardwareSettings {
  /** Confirm dialog before every upload (until "Don't ask again for this project"). */
  askBeforeUploading: boolean
  /** Last port used per board part instance id. */
  lastPortByBoard: Record<string, string>
  /** Project ids where the confirm dialog was turned off. */
  skipConfirmProjects: string[]
}

export const DEFAULT_HARDWARE_SETTINGS: HardwareSettings = {
  askBeforeUploading: true,
  lastPortByBoard: {},
  skipConfirmProjects: [],
}

export function loadHardwareSettings(
  storage: Pick<Storage, 'getItem'> | undefined,
): HardwareSettings {
  try {
    const raw = storage?.getItem(HARDWARE_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_HARDWARE_SETTINGS, lastPortByBoard: {}, skipConfirmProjects: [] }
    const p = JSON.parse(raw) as Partial<HardwareSettings>
    const ports: Record<string, string> = {}
    if (p.lastPortByBoard && typeof p.lastPortByBoard === 'object') {
      for (const [k, v] of Object.entries(p.lastPortByBoard))
        if (typeof v === 'string') ports[k] = v
    }
    return {
      askBeforeUploading: p.askBeforeUploading !== false,
      lastPortByBoard: ports,
      skipConfirmProjects: Array.isArray(p.skipConfirmProjects)
        ? p.skipConfirmProjects.filter((x): x is string => typeof x === 'string')
        : [],
    }
  } catch {
    return { ...DEFAULT_HARDWARE_SETTINGS, lastPortByBoard: {}, skipConfirmProjects: [] }
  }
}

export function saveHardwareSettings(
  storage: Pick<Storage, 'setItem'> | undefined,
  settings: HardwareSettings,
): void {
  try {
    storage?.setItem(HARDWARE_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Storage full or blocked: the setting just won't persist.
  }
}
