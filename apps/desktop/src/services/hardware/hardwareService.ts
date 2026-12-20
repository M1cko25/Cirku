import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { CompileDiagnostic } from '@cirku/ui'

/**
 * Real boards over USB (Phase 8, ADR-085). Thin wrapper over the Tauri commands and events named
 * in the design note "Real Boards USB v1", section H. All of these are user-only: nothing here is
 * exposed to the assistant or to MCP.
 */

export interface HwPort {
  address: string
  label: string
  protocol: string
  vid?: string
  pid?: string
  detectedFqbn?: string
  detectedName?: string
}

export type HwUploadErrorKind =
  'busy' | 'permission' | 'no_answer' | 'compile' | 'core_missing' | 'no_port' | 'other'

export interface HwUploadRequest {
  uploadId: string
  fqbn: string
  source: string
  sketchName: string
  port: string
}

export interface HwUploadResult {
  ok: boolean
  errorKind?: HwUploadErrorKind
  message?: string
  diagnostics?: CompileDiagnostic[]
  log: string
}

export interface HwUploadEvent {
  uploadId: string
  phase: 'compiling' | 'uploading' | 'done' | 'error'
  percent?: number
  message?: string
}

export interface HwSerialEvent {
  sessionId: string
  kind: 'data' | 'closed' | 'error'
  data?: string
}

export const HW_UPLOAD_EVENT = 'cirku://hw-upload'
export const HW_SERIAL_EVENT = 'cirku://hw-serial'

export interface HardwareBackend {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>
  listen<T>(event: string, handler: (payload: T) => void): Promise<() => void>
}

export interface HardwareService {
  listPorts(): Promise<HwPort[]>
  upload(request: HwUploadRequest): Promise<HwUploadResult>
  serialOpen(port: string, baud: number): Promise<string>
  serialWrite(sessionId: string, data: string): Promise<void>
  serialReset(sessionId: string): Promise<void>
  serialClose(sessionId: string): Promise<void>
  onUploadEvent(handler: (e: HwUploadEvent) => void): Promise<() => void>
  onSerialEvent(handler: (e: HwSerialEvent) => void): Promise<() => void>
}

export function createHardwareService(backend: HardwareBackend): HardwareService {
  return {
    listPorts: async () => ((await backend.invoke('hw_list_ports')) as HwPort[] | null) ?? [],
    upload: async (request) => (await backend.invoke('hw_upload', { request })) as HwUploadResult,
    serialOpen: async (port, baud) =>
      (await backend.invoke('hw_serial_open', { port, baud })) as string,
    serialWrite: async (sessionId, data) => {
      await backend.invoke('hw_serial_write', { sessionId, data })
    },
    serialReset: async (sessionId) => {
      await backend.invoke('hw_serial_reset', { sessionId })
    },
    serialClose: async (sessionId) => {
      await backend.invoke('hw_serial_close', { sessionId })
    },
    onUploadEvent: (handler) => backend.listen<HwUploadEvent>(HW_UPLOAD_EVENT, handler),
    onSerialEvent: (handler) => backend.listen<HwSerialEvent>(HW_SERIAL_EVENT, handler),
  }
}

/** The real Tauri backend. Only call in the desktop app (`isTauri()`). */
export const tauriHardwareBackend: HardwareBackend = {
  invoke: (cmd, args) => invoke(cmd, args),
  listen: (event, handler) => listen(event, (e) => handler(e.payload as never)),
}

let service: HardwareService | null = null

export function getHardwareService(): HardwareService {
  service ??= createHardwareService(tauriHardwareBackend)
  return service
}

/** Tests swap the service. */
export function setHardwareService(next: HardwareService | null): void {
  service = next
}
