import { inject, type App, type InjectionKey } from 'vue'
import type { Platform } from './types'

export type {
  AiModelInfo,
  AiStreamMessage,
  McpEvent,
  McpInfo,
  BoardCoreId,
  CompileDiagnostic,
  CompileSketchRequest,
  CompileSketchResult,
  FileDialogFilter,
  InstalledCoreInfo,
  OpenFileDialogOptions,
  Platform,
  PlatformOs,
  RecentFileCheck,
  SaveFileDialogOptions,
  ToolchainProgress,
  ToolchainStatus,
} from './types'
export { createDesktopPlatform } from './desktop'
export { createMockPlatform, type MockPlatformOptions } from './mock'

export const PlatformKey: InjectionKey<Platform> = Symbol('cirku.platform')

/** True when running inside the Tauri webview. */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function installPlatform(app: App, platform: Platform): void {
  app.provide(PlatformKey, platform)
}

/** Components call this, never `invoke` directly. */
export function usePlatform(): Platform {
  const platform = inject(PlatformKey)
  if (!platform) throw new Error('No platform installed. Call installPlatform() in main.ts.')
  return platform
}
