import type {
  CompileDiagnostic,
  CompileSketchRequest,
  CompileSketchResult,
  Platform,
  PlatformOs,
  RecentFileCheck,
  ToolchainStatus,
} from './types'

export interface MockPlatformOptions extends Partial<Platform> {
  /** Initial virtual project files for tests or dev:web sessions. */
  initialFiles?: Record<string, string>
  /** Initial virtual binary files (e.g. .glb/.stl/.obj fixtures for tests). */
  initialBinaryFiles?: Record<string, Uint8Array>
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
  const { initialFiles, initialBinaryFiles, initialAppData, ...overrides } = options
  const files = new Map<string, string>(Object.entries(initialFiles ?? {}))
  const binaryFiles = new Map<string, Uint8Array>(Object.entries(initialBinaryFiles ?? {}))
  const appData = new Map<string, string>(Object.entries(initialAppData ?? {}))
  const appDataBinary = new Map<string, Uint8Array>()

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

    async readBinaryFile(path) {
      const bin = binaryFiles.get(path)
      if (bin !== undefined) return bin
      const text = files.get(path)
      if (text !== undefined) return new TextEncoder().encode(text)
      throw new Error(`File not found: ${path}`)
    },

    async writeTextFile(path, contents) {
      files.set(path, contents)
    },

    async writeBinaryFile(path, contents) {
      binaryFiles.set(path, contents)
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
      appDataBinary.delete(relativePath)
    },

    async readAppDataBinaryFile(relativePath) {
      return appDataBinary.get(relativePath) ?? null
    },

    async writeAppDataBinaryFile(relativePath, contents) {
      appDataBinary.set(relativePath, contents)
    },

    async listAppDataDir(relativePath) {
      const prefix = relativePath.replace(/\/+$/, '') + '/'
      const names = new Set<string>()
      for (const key of [...appData.keys(), ...appDataBinary.keys()]) {
        if (!key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        if (rest && !rest.includes('/')) names.add(rest)
      }
      return [...names].sort()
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

    async getToolchainStatus(): Promise<ToolchainStatus> {
      return {
        ready: true,
        avrVersion: '1.8.6-mock',
        cliVersion: '1.6.0-mock',
        offline: true,
        error: null,
      }
    },

    async ensureAvrToolchain(): Promise<ToolchainStatus> {
      return {
        ready: true,
        avrVersion: '1.8.6-mock',
        cliVersion: '1.6.0-mock',
        offline: true,
        error: null,
      }
    },

    async onToolchainProgress() {
      return () => {}
    },

    async compileSketch(request: CompileSketchRequest): Promise<CompileSketchResult> {
      const diagnostics: CompileDiagnostic[] = []
      const sketchFile = request.sketchName ?? 'sketch.ino'
      const lines = request.source.split(/\r?\n/)
      lines.forEach((line, idx) => {
        if (line.includes('#error')) {
          diagnostics.push({
            file: sketchFile,
            line: idx + 1,
            column: 1,
            severity: 'error',
            message: line.trim(),
          })
        }
      })
      if (!request.source.includes('void setup') || !request.source.includes('void loop')) {
        diagnostics.push({
          file: sketchFile,
          line: 1,
          column: 1,
          severity: 'error',
          message: 'Sketch must define void setup() and void loop()',
        })
      }
      if (diagnostics.length > 0) {
        return {
          success: false,
          cached: false,
          durationMs: 12,
          hex: null,
          sizeBytes: null,
          diagnostics,
          stdout: '',
          stderr: diagnostics
            .map((d) => `${d.file}:${d.line}:${d.column}: error: ${d.message}`)
            .join('\n'),
        }
      }
      // Minimal valid Intel HEX placeholder for mock/dev:web (desktop compiles real firmware via arduino-cli;
      // compilerService in apps/desktop also maps mock mode to real prebuilt Blink/Serial HEX fixtures).
      return {
        success: true,
        cached: false,
        durationMs: 15,
        hex: ':00000001FF\n',
        sizeBytes: 924,
        diagnostics: [],
        stdout: '',
        stderr: '',
      }
    },

    ...overrides,
  }
}
