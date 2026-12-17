export type PlatformOs = 'windows' | 'macos' | 'linux'

export interface FileDialogFilter {
  name: string
  extensions: string[]
}

export interface OpenFileDialogOptions {
  title?: string
  defaultPath?: string
  filters?: FileDialogFilter[]
}

export interface SaveFileDialogOptions {
  title?: string
  defaultPath?: string
  filters?: FileDialogFilter[]
}

export interface RecentFileCheck {
  path: string
  exists: boolean
}

export interface ToolchainStatus {
  ready: boolean
  avrVersion: string | null
  cliVersion: string | null
  offline: boolean
  error: string | null
}

export interface ToolchainProgress {
  stage: string
  percent: number
  message: string
}

/**
 * Downloadable compilers. `cirku:zig` is Zig for ESP32 HAL builds (ADR-052); `esp32:esp32` is the
 * old arduino-cli ESP32 core, no longer used but still listed while installed so it can be removed.
 */
export type BoardCoreId = 'arduino:avr' | 'esp32:esp32' | 'rp2040:rp2040' | 'cirku:zig'

export interface InstalledCoreInfo {
  id: BoardCoreId
  name: string
  version: string | null
  installed: boolean
  sizeBytes: number
  bundled: boolean
  approxDownloadMb: number
}

export interface CompileDiagnostic {
  file: string
  line: number
  column: number
  severity: 'error' | 'warning'
  message: string
}

export interface CompileSketchRequest {
  fqbn: string
  source: string
  sketchName?: string
}

export interface CompileSketchResult {
  success: boolean
  cached: boolean
  durationMs: number
  hex: string | null
  /** Base64 .uf2 image for RP2040 boards (they have no Intel HEX output; ADR-044). */
  uf2Base64?: string | null
  /** Base64 WebAssembly module for the ESP32 DevKit in HAL mode (bundled Zig; ADR-046). */
  wasmBase64?: string | null
  sizeBytes: number | null
  diagnostics: CompileDiagnostic[]
  stdout: string
  stderr: string
}

/** Everything the UI needs from the operating system goes through this interface (tauri-command skill). */
export interface Platform {
  readonly kind: 'desktop' | 'mock'
  readonly os: PlatformOs
  appVersion(): Promise<string>
  openFileDialog(options?: OpenFileDialogOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileDialogOptions): Promise<string | null>
  readTextFile(path: string): Promise<string>
  readBinaryFile(path: string): Promise<Uint8Array>
  writeTextFile(path: string, contents: string): Promise<void>
  /** Write bytes to a path the user picked in a save dialog (e.g. a .cirkupart export). */
  writeBinaryFile(path: string, contents: Uint8Array): Promise<void>
  getDefaultProjectsDir(): Promise<string | null>
  readAppDataTextFile(relativePath: string): Promise<string | null>
  writeAppDataTextFile(relativePath: string, contents: string): Promise<void>
  removeAppDataFile(relativePath: string): Promise<void>
  /** Binary app-data files; scope is limited in capabilities (e.g. `custom-parts/`). */
  readAppDataBinaryFile(relativePath: string): Promise<Uint8Array | null>
  writeAppDataBinaryFile(relativePath: string, contents: Uint8Array): Promise<void>
  /** File names (not paths) directly inside an app-data folder; empty if it does not exist. */
  listAppDataDir(relativePath: string): Promise<string[]>
  checkRecentFiles(): Promise<RecentFileCheck[]>
  revealInFolder(path: string): Promise<void>
  setWindowTitle(title: string): Promise<void>
  /**
   * Registers a window-close interceptor. Returning `true` allows the window to close;
   * returning `false` cancels the close.
   */
  onCloseRequested(handler: () => Promise<boolean> | boolean): Promise<() => void>
  closeWindow(): Promise<void>
  takePendingOpenFiles(): Promise<string[]>
  onOpenFile(handler: (path: string) => void): Promise<() => void>
  getToolchainStatus(): Promise<ToolchainStatus>
  ensureAvrToolchain(): Promise<ToolchainStatus>
  onToolchainProgress(handler: (progress: ToolchainProgress) => void): Promise<() => void>
  compileSketch(request: CompileSketchRequest): Promise<CompileSketchResult>
  listInstalledCores(): Promise<InstalledCoreInfo[]>
  installBoardCore(coreId: BoardCoreId): Promise<InstalledCoreInfo>
  updateBoardCore(coreId: BoardCoreId): Promise<InstalledCoreInfo>
  removeBoardCore(coreId: BoardCoreId): Promise<void>
  /** Opens a web page in the system browser (sign-in, Download Cirku). */
  openExternalUrl(url: string): Promise<void>
  /** OS keychain / secure store (Credential Manager, macOS Keychain, Secret Service). */
  secureStoreGet(key: string): Promise<string | null>
  secureStoreSet(key: string, value: string): Promise<void>
  secureStoreDelete(key: string): Promise<void>
  /** The PC name shown in version history and the conflict prompt. */
  getDeviceName(): Promise<string>
  /** cirku://auth-callback and cirku://open/<slug> links received before the UI subscribed. */
  takePendingDeepLinks(): Promise<string[]>
  onDeepLink(handler: (url: string) => void): Promise<() => void>
}
