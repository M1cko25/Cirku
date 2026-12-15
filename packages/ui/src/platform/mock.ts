import type { Platform, PlatformOs, RecentFileCheck } from './types'

export interface MockPlatformOptions extends Partial<Platform> {
  /** Initial virtual project files for tests or dev:web sessions. */
  initialFiles?: Record<string, string>
  /** Initial virtual app-data files (e.g. `recent-files.json`, `recovery/autosave.json`). */
  initialAppData?: Record<string, string>
}

function detectMockOs(): PlatformOs {
  if (typeof navigator === 'undefined') return 'windows'
  const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase()
  if (ua.includes('mac')) return 'macos'
  if (ua.includes('linux')) return 'linux'
  return 'windows'
}

/** Fake platform for Vitest and for running the UI in a plain browser during development. */
export function createMockPlatform(options: MockPlatformOptions = {}): Platform {
  const { initialFiles, initialAppData, ...overrides } = options
  const files = new Map<string, string>(Object.entries(initialFiles ?? {}))
  const appData = new Map<string, string>(Object.entries(initialAppData ?? {}))

  return {
    kind: 'mock',
    os: detectMockOs(),
    appVersion: async () => '0.0.0-mock',

    async openFileDialog() {
      const first = files.keys().next()
      return first.done ? null : first.value
    },

    async saveFileDialog(dialogOptions) {
      return dialogOptions?.defaultPath ?? '/Documents/Cirku/Untitled.cirku'
    },

    async readTextFile(path) {
      const content = files.get(path)
      if (content === undefined) {
        throw new Error(`File not found: ${path}`)
      }
      return content
    },

    async writeTextFile(path, contents) {
      files.set(path, contents)
    },

    async getDefaultProjectsDir() {
      return '/Documents/Cirku'
    },

    async readAppDataTextFile(relativePath) {
      return appData.get(relativePath) ?? null
    },

    async writeAppDataTextFile(relativePath, contents) {
      appData.set(relativePath, contents)
    },

    async removeAppDataFile(relativePath) {
      appData.delete(relativePath)
    },

    async checkRecentFiles(): Promise<RecentFileCheck[]> {
      const raw = appData.get('recent-files.json')
      if (!raw) return []
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        return parsed
          .filter(
            (item): item is { path: string } =>
              typeof item === 'object' &&
              item !== null &&
              typeof (item as { path?: unknown }).path === 'string',
          )
          .map((item) => ({ path: item.path, exists: files.has(item.path) }))
      } catch {
        return []
      }
    },

    async revealInFolder() {
      // No-op in mock mode.
    },

    async setWindowTitle(title) {
      if (typeof document !== 'undefined') {
        document.title = title
      }
    },

    async onCloseRequested() {
      return () => {}
    },

    async closeWindow() {
      // No-op in mock mode.
    },

    async takePendingOpenFiles() {
      return []
    },

    async onOpenFile() {
      return () => {}
    },

    ...overrides,
  }
}
