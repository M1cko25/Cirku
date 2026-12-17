import type {
  BoardCoreId,
  CompileDiagnostic,
  CompileSketchRequest,
  CompileSketchResult,
  InstalledCoreInfo,
  Platform,
  PlatformOs,
  RecentFileCheck,
  ToolchainProgress,
  ToolchainStatus,
} from './types'

/** `ESP32_HAL_FQBN` in apps/desktop compilerService.ts (the ESP32 DevKit in HAL mode). */
const MOCK_ESP32_HAL_FQBN = 'cirku:esp32hal:devkit'
/** `ESP8266_HAL_FQBN` in compilerService.ts (NodeMCU and ESP-01). */
const MOCK_ESP8266_HAL_FQBN = 'cirku:esp8266hal:nodemcu'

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
  const secureStore = new Map<string, string>()
  const progressHandlers = new Set<(progress: ToolchainProgress) => void>()
  const mockCores: InstalledCoreInfo[] = [
    {
      id: 'arduino:avr',
      name: 'Arduino AVR Boards',
      version: '1.8.6',
      installed: true,
      sizeBytes: 148 * 1024 * 1024,
      bundled: true,
      approxDownloadMb: 145,
    },
    {
      id: 'esp32:esp32',
      name: 'ESP32 Boards',
      version: null,
      installed: false,
      sizeBytes: 0,
      bundled: false,
      approxDownloadMb: 300,
    },
    {
      id: 'rp2040:rp2040',
      name: 'Raspberry Pi Pico / RP2040',
      version: null,
      installed: false,
      sizeBytes: 0,
      bundled: false,
      approxDownloadMb: 210,
    },
    {
      id: 'cirku:zig',
      name: 'ESP32 compiler (Zig 0.17.1)',
      version: null,
      installed: false,
      sizeBytes: 0,
      bundled: false,
      approxDownloadMb: 100,
    },
  ]

  const emitProgress = (progress: ToolchainProgress) => {
    for (const h of progressHandlers) {
      h(progress)
    }
  }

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

    async onToolchainProgress(handler) {
      progressHandlers.add(handler)
      return () => {
        progressHandlers.delete(handler)
      }
    },

    async listInstalledCores(): Promise<InstalledCoreInfo[]> {
      return mockCores.map((c) => ({ ...c }))
    },

    async installBoardCore(coreId: BoardCoreId): Promise<InstalledCoreInfo> {
      const target = mockCores.find((c) => c.id === coreId)
      if (!target) throw new Error(`Unknown core: ${coreId}`)
      emitProgress({
        stage: 'downloading',
        percent: 25,
        message: `Downloading ${target.name}… 25 %`,
      })
      emitProgress({
        stage: 'downloading',
        percent: 80,
        message: `Installing ${target.name}… 80 %`,
      })
      target.installed = true
      target.version =
        { 'esp32:esp32': '3.1.1', 'rp2040:rp2040': '3.9.5', 'cirku:zig': '0.17.1' }[
          coreId as string
        ] ?? '1.8.6'
      target.sizeBytes = target.approxDownloadMb * 1024 * 1024
      emitProgress({
        stage: 'ready',
        percent: 100,
        message: `${target.name} ready`,
      })
      return { ...target }
    },

    async updateBoardCore(coreId: BoardCoreId): Promise<InstalledCoreInfo> {
      const target = mockCores.find((c) => c.id === coreId)
      if (!target) throw new Error(`Unknown core: ${coreId}`)
      if (!target.installed) {
        return this.installBoardCore(coreId)
      }
      emitProgress({
        stage: 'downloading',
        percent: 60,
        message: `Checking updates for ${target.name}…`,
      })
      emitProgress({
        stage: 'ready',
        percent: 100,
        message: `${target.name} is up to date`,
      })
      return { ...target }
    },

    async removeBoardCore(coreId: BoardCoreId): Promise<void> {
      const target = mockCores.find((c) => c.id === coreId)
      if (!target) throw new Error(`Unknown core: ${coreId}`)
      target.installed = false
      target.version = null
      target.sizeBytes = 0
    },

    async compileSketch(request: CompileSketchRequest): Promise<CompileSketchResult> {
      const diagnostics: CompileDiagnostic[] = []
      const sketchFile = request.sketchName ?? 'sketch.ino'
      if (request.fqbn === MOCK_ESP32_HAL_FQBN || request.fqbn === MOCK_ESP8266_HAL_FQBN) {
        // The ESP32 HAL compiler (Zig) runs in the desktop app only (ADR-046, ADR-052).
        const message = 'ESP32 HAL compile needs the desktop app (it downloads the compiler).'
        return {
          success: false,
          cached: false,
          durationMs: 1,
          hex: null,
          sizeBytes: null,
          diagnostics: [{ file: sketchFile, line: 1, column: 1, severity: 'error', message }],
          stdout: '',
          stderr: message,
        }
      }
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

    async openExternalUrl() {
      // No-op in mock mode.
    },

    async secureStoreGet(key: string) {
      return secureStore.get(key) ?? null
    },

    async secureStoreSet(key: string, value: string) {
      secureStore.set(key, value)
    },

    async secureStoreDelete(key: string) {
      secureStore.delete(key)
    },

    async aiKeyStatus() {
      return { hasKey: secureStore.has('mock-ai-key') }
    },
    async aiSaveKey(key: string) {
      secureStore.set('mock-ai-key', key)
    },
    async aiRemoveKey() {
      secureStore.delete('mock-ai-key')
    },
    async aiListModels() {
      return [{ id: 'mock-model', displayName: 'Mock model' }]
    },
    async aiStreamMessage() {
      // Streaming is provided by a test provider in the app's services.
    },
    async aiCancel() {},
    async onAiStream() {
      return () => {}
    },

    async mcpAttach() {
      return {
        exePath: 'C:\\Cirku\\cirku.exe',
        isDev: false,
        claudeDesktopConfig: null,
        running: true,
      }
    },
    async mcpRespond() {},
    async mcpDisconnect() {},
    async mcpRevealClaudeConfig() {},
    async onMcpEvent() {
      return () => {}
    },

    async getDeviceName() {
      return 'MOCK-PC'
    },

    async takePendingDeepLinks() {
      return []
    },

    async onDeepLink() {
      return () => {}
    },

    ...overrides,
  }
}
