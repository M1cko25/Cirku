import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { documentDir, join } from '@tauri-apps/api/path'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open, save } from '@tauri-apps/plugin-dialog'
import { openUrl } from '@tauri-apps/plugin-opener'
import {
  BaseDirectory,
  exists,
  mkdir,
  readDir,
  readFile,
  readTextFile,
  remove,
  writeFile,
  writeTextFile,
} from '@tauri-apps/plugin-fs'
import type {
  AiModelInfo,
  AiStreamMessage,
  BoardCoreId,
  CompileSketchResult,
  InstalledCoreInfo,
  McpEvent,
  McpInfo,
  Platform,
  PlatformOs,
  RecentFileCheck,
  ToolchainProgress,
  ToolchainStatus,
} from './types'

const OPEN_FILE_EVENT = 'cirku://open-file'
const TOOLCHAIN_PROGRESS_EVENT = 'toolchain://progress'
const DEEP_LINK_EVENT = 'cirku://deep-link'

function detectPlatformOs(): PlatformOs {
  if (typeof navigator === 'undefined') return 'windows'
  const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase()
  if (ua.includes('mac')) return 'macos'
  if (ua.includes('linux')) return 'linux'
  return 'windows'
}

function parentRelativeDir(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  return idx > 0 ? normalized.slice(0, idx) : ''
}

export function createDesktopPlatform(): Platform {
  const os = detectPlatformOs()

  return {
    kind: 'desktop',
    os,
    appVersion: () => getVersion(),

    async openFileDialog(options) {
      const selected = await open({
        multiple: false,
        directory: false,
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      })
      if (Array.isArray(selected)) return selected[0] ?? null
      return selected ?? null
    },

    async saveFileDialog(options) {
      const selected = await save({
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
      })
      return selected ?? null
    },

    readTextFile: (path) => readTextFile(path),
    readBinaryFile: (path) => readFile(path),
    writeTextFile: (path, contents) => writeTextFile(path, contents),
    writeBinaryFile: (path, contents) => writeFile(path, contents),

    async getDefaultProjectsDir() {
      try {
        const docs = await documentDir()
        try {
          await mkdir('Cirku', { baseDir: BaseDirectory.Document, recursive: true })
        } catch {
          // Directory may already exist or Documents may be read-only; dialog still handles it.
        }
        return await join(docs, 'Cirku')
      } catch {
        return null
      }
    },

    async readAppDataTextFile(relativePath) {
      const present = await exists(relativePath, { baseDir: BaseDirectory.AppData })
      if (!present) return null
      return readTextFile(relativePath, { baseDir: BaseDirectory.AppData })
    },

    async writeAppDataTextFile(relativePath, contents) {
      const dir = parentRelativeDir(relativePath)
      try {
        await mkdir(dir, { baseDir: BaseDirectory.AppData, recursive: true })
      } catch {
        // Parent may already exist.
      }
      await writeTextFile(relativePath, contents, { baseDir: BaseDirectory.AppData })
    },

    async removeAppDataFile(relativePath) {
      const present = await exists(relativePath, { baseDir: BaseDirectory.AppData })
      if (present) {
        await remove(relativePath, { baseDir: BaseDirectory.AppData })
      }
    },

    async readAppDataBinaryFile(relativePath) {
      const present = await exists(relativePath, { baseDir: BaseDirectory.AppData })
      if (!present) return null
      return readFile(relativePath, { baseDir: BaseDirectory.AppData })
    },

    async writeAppDataBinaryFile(relativePath, contents) {
      const dir = parentRelativeDir(relativePath)
      try {
        await mkdir(dir, { baseDir: BaseDirectory.AppData, recursive: true })
      } catch {
        // Parent may already exist.
      }
      await writeFile(relativePath, contents, { baseDir: BaseDirectory.AppData })
    },

    async listAppDataDir(relativePath) {
      const present = await exists(relativePath, { baseDir: BaseDirectory.AppData })
      if (!present) return []
      const entries = await readDir(relativePath, { baseDir: BaseDirectory.AppData })
      return entries.filter((e) => e.isFile).map((e) => e.name)
    },

    checkRecentFiles: () => invoke<RecentFileCheck[]>('check_recent_files'),

    revealInFolder: (path) => invoke<void>('reveal_project_file', { path }),

    async setWindowTitle(title) {
      if (typeof document !== 'undefined') {
        document.title = title
      }
      await getCurrentWindow().setTitle(title)
    },

    async onCloseRequested(handler) {
      const win = getCurrentWindow()
      let handling = false
      return win.onCloseRequested(async (event) => {
        event.preventDefault()
        if (handling) return
        handling = true
        try {
          const shouldClose = await handler()
          if (shouldClose) {
            await win.destroy()
          }
        } finally {
          handling = false
        }
      })
    },

    async closeWindow() {
      await getCurrentWindow().destroy()
    },

    takePendingOpenFiles: () => invoke<string[]>('take_pending_open_files'),

    onOpenFile: (handler) => listen<string>(OPEN_FILE_EVENT, (event) => handler(event.payload)),

    getToolchainStatus: () => invoke<ToolchainStatus>('get_toolchain_status'),

    ensureAvrToolchain: () => invoke<ToolchainStatus>('ensure_avr_toolchain'),

    onToolchainProgress: (handler) =>
      listen<ToolchainProgress>(TOOLCHAIN_PROGRESS_EVENT, (event) => handler(event.payload)),

    compileSketch: (request) => invoke<CompileSketchResult>('compile_arduino_sketch', { request }),

    listInstalledCores: () => invoke<InstalledCoreInfo[]>('list_installed_cores'),

    installBoardCore: (coreId: BoardCoreId) =>
      invoke<InstalledCoreInfo>('install_board_core', { coreId }),

    updateBoardCore: (coreId: BoardCoreId) =>
      invoke<InstalledCoreInfo>('update_board_core', { coreId }),

    removeBoardCore: (coreId: BoardCoreId) => invoke<void>('remove_board_core', { coreId }),

    openExternalUrl: (url) => openUrl(url),

    secureStoreGet: (key) => invoke<string | null>('secure_store_get', { key }),

    secureStoreSet: (key, value) => invoke<void>('secure_store_set', { key, value }),

    secureStoreDelete: (key) => invoke<void>('secure_store_delete', { key }),

    aiKeyStatus: () => invoke<{ hasKey: boolean }>('ai_key_status'),
    aiSaveKey: (key) => invoke<void>('ai_save_key', { key }),
    aiRemoveKey: () => invoke<void>('ai_remove_key'),
    aiListModels: () => invoke<AiModelInfo[]>('ai_list_models'),
    aiStreamMessage: (requestId, body) => invoke<void>('ai_stream_message', { requestId, body }),
    aiCancel: (requestId) => invoke<void>('ai_cancel', { requestId }),
    onAiStream: (handler) =>
      listen<AiStreamMessage>('cirku://ai-stream', (e) => handler(e.payload)),

    mcpAttach: () => invoke<McpInfo>('mcp_attach'),
    mcpRespond: (conn, line) => invoke<void>('mcp_respond', { conn, line }),
    mcpDisconnect: (conn) => invoke<void>('mcp_disconnect', { conn }),
    mcpRevealClaudeConfig: () => invoke<void>('mcp_reveal_claude_config'),
    onMcpEvent: (handler) => listen<McpEvent>('cirku://mcp', (e) => handler(e.payload)),

    getDeviceName: () => invoke<string>('get_device_name'),

    takePendingDeepLinks: () => invoke<string[]>('take_pending_deep_links'),

    onDeepLink: (handler) => listen<string>(DEEP_LINK_EVENT, (event) => handler(event.payload)),
  }
}
