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

/** Everything the UI needs from the operating system goes through this interface (tauri-command skill). */
export interface Platform {
  readonly kind: 'desktop' | 'mock'
  readonly os: PlatformOs
  appVersion(): Promise<string>
  openFileDialog(options?: OpenFileDialogOptions): Promise<string | null>
  saveFileDialog(options?: SaveFileDialogOptions): Promise<string | null>
  readTextFile(path: string): Promise<string>
  writeTextFile(path: string, contents: string): Promise<void>
  getDefaultProjectsDir(): Promise<string | null>
  readAppDataTextFile(relativePath: string): Promise<string | null>
  writeAppDataTextFile(relativePath: string, contents: string): Promise<void>
  removeAppDataFile(relativePath: string): Promise<void>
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
}
