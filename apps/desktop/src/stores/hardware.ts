import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { isTauri, type BoardCoreId, type CompileDiagnostic } from '@cirku/ui'
import { SerialLineBuffer, type SerialOutputLine } from '@/services/serialBuffer'
import {
  getHardwareService,
  type HwPort,
  type HwSerialEvent,
  type HwUploadEvent,
  type HwUploadResult,
} from '@/services/hardware/hardwareService'
import {
  compileErrorTitle,
  describeUploadError,
  formatDisconnected,
  isSerialPort,
  parseSerialBaud,
  realFqbnForPart,
} from '@/services/hardware/hardwareFormat'
import {
  loadHardwareSettings,
  saveHardwareSettings,
  type HardwareSettings,
} from '@/services/hardware/hardwareSettings'
import { getArduinoBoardSpec } from '@/services/compilerService'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

export type UploadPhase = 'idle' | 'compiling' | 'uploading' | 'done' | 'error'

export interface UploadState {
  phase: UploadPhase
  boardId: string
  boardName: string
  boardLabel: string
  port: string
  percent: number | null
  /** Plain-language error. */
  errorTitle: string | null
  copyCommand: string | null
  coreId: string | null
  log: string
  diagnostics: CompileDiagnostic[]
}

export type SerialSource = { kind: 'sim' } | { kind: 'real'; port: string }

export type RealSerialStatus = 'closed' | 'open' | 'waiting'

const PORT_POLL_MS = 2000
const RELEASE_GRACE_MS = 400
const REAL_LINE_LIMIT = 2000

/** Real boards over USB (Phase 8, ADR-085): ports, upload, and the real serial source. */
export const useHardwareStore = defineStore('hardware', () => {
  const projectStore = useProjectStore()
  const compilerStore = useCompilerStore()
  const editorStore = useEditorStore()
  const storage = typeof localStorage === 'undefined' ? undefined : localStorage

  const settings = ref<HardwareSettings>(loadHardwareSettings(storage))
  const ports = ref<HwPort[]>([])
  const portsLoaded = ref(false)
  const portsError = ref<string | null>(null)
  const upload = ref<UploadState | null>(null)
  /** Confirm dialog request, resolved by the dialog component. */
  const confirmRequest = ref<{ boardName: string; port: string } | null>(null)
  let confirmResolver: ((ok: boolean) => void) | null = null

  const serialSource = ref<SerialSource>({ kind: 'sim' })
  const realBaud = ref(9600)
  const realStatus = ref<RealSerialStatus>('closed')
  const realError = ref<string | null>(null)
  const realLines = shallowRef<readonly SerialOutputLine[]>([])
  const realPort = computed(() =>
    serialSource.value.kind === 'real' ? serialSource.value.port : null,
  )

  let sessionId: string | null = null
  let opening = false
  let viewers = 0
  let reopenAfterUpload = false
  let lineBuffer = new SerialLineBuffer(REAL_LINE_LIMIT)
  let lastEmittedId = 0
  let openedAtMs = 0
  const lineListeners = new Set<(line: SerialOutputLine) => void>()
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let pollUsers = 0
  let unlisteners: (() => void)[] = []
  let listening = false
  let uploadSeq = 0
  let activeUploadId: string | null = null

  const serialPorts = computed(() => ports.value.filter(isSerialPort))
  const isUploading = computed(
    () => upload.value?.phase === 'compiling' || upload.value?.phase === 'uploading',
  )

  function persist() {
    saveHardwareSettings(storage, settings.value)
  }

  function setAskBeforeUploading(on: boolean) {
    settings.value = { ...settings.value, askBeforeUploading: on }
    persist()
  }

  function rememberPort(boardId: string, port: string) {
    settings.value = {
      ...settings.value,
      lastPortByBoard: { ...settings.value.lastPortByBoard, [boardId]: port },
    }
    persist()
  }

  function lastPortFor(boardId: string): string | null {
    return settings.value.lastPortByBoard[boardId] ?? null
  }

  function skipConfirmForProject(projectId: string) {
    if (settings.value.skipConfirmProjects.includes(projectId)) return
    settings.value = {
      ...settings.value,
      skipConfirmProjects: [...settings.value.skipConfirmProjects, projectId],
    }
    persist()
  }

  async function refreshPorts() {
    if (!isTauri()) {
      portsLoaded.value = true
      return
    }
    try {
      ports.value = await getHardwareService().listPorts()
      portsError.value = null
    } catch (err) {
      portsError.value = err instanceof Error ? err.message : String(err)
    } finally {
      portsLoaded.value = true
    }
  }

  /** Poll ports every 2 s while something shows them (dropdown, Settings, a waiting monitor). */
  function startPortPolling() {
    pollUsers++
    if (pollTimer) return
    void refreshPorts()
    pollTimer = setInterval(() => {
      void refreshPorts().then(() => void maybeReconnect())
    }, PORT_POLL_MS)
  }

  function stopPortPolling() {
    pollUsers = Math.max(0, pollUsers - 1)
    if (pollUsers === 0 && pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  // ---- upload ----

  function boardInfo(boardId: string) {
    const part = projectStore.project.parts.find((p) => p.id === boardId)
    if (!part) return null
    const spec = getArduinoBoardSpec(part.partId)
    if (!spec) return null
    const fqbn = realFqbnForPart(part.partId, spec.fqbn)
    return { part, spec, fqbn }
  }

  /** Boards in the scene that can be flashed over USB in v1. */
  const uploadableBoards = computed(() =>
    compilerStore.arduinoBoards.filter((b) => boardInfo(b.id)?.fqbn),
  )

  function needsConfirm(): boolean {
    return (
      settings.value.askBeforeUploading &&
      !settings.value.skipConfirmProjects.includes(projectStore.project.id)
    )
  }

  function askConfirm(boardName: string, port: string): Promise<boolean> {
    confirmRequest.value = { boardName, port }
    return new Promise((resolve) => {
      confirmResolver = resolve
    })
  }

  function answerConfirm(ok: boolean, dontAskAgain = false) {
    if (ok && dontAskAgain) skipConfirmForProject(projectStore.project.id)
    confirmRequest.value = null
    confirmResolver?.(ok)
    confirmResolver = null
  }

  function onUploadEvent(e: HwUploadEvent) {
    const u = upload.value
    if (!u || e.uploadId !== activeUploadId) return
    if (e.phase === 'compiling' || e.phase === 'uploading') {
      upload.value = {
        ...u,
        phase: e.phase,
        percent: e.percent ?? (e.phase === 'compiling' ? null : u.percent),
      }
    }
  }

  function onSerialEvent(e: HwSerialEvent) {
    if (e.sessionId !== sessionId) return
    if (e.kind === 'data') {
      if (e.data) pushRealData(e.data)
    } else if (e.kind === 'closed') {
      sessionId = null
      if (reopenAfterUpload || isUploading.value) {
        realStatus.value = 'closed'
        return
      }
      const port = realPort.value
      if (port) {
        pushNotice(formatDisconnected(port))
        realStatus.value = 'waiting'
        startPortPolling()
      }
    } else {
      realError.value = e.data || 'Serial error'
    }
  }

  async function ensureListening() {
    if (listening || !isTauri()) return
    listening = true
    const svc = getHardwareService()
    unlisteners = [await svc.onUploadEvent(onUploadEvent), await svc.onSerialEvent(onSerialEvent)]
  }

  function dispose() {
    for (const u of unlisteners) u()
    unlisteners = []
    listening = false
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = null
  }

  function fail(base: UploadState, title: string, result?: HwUploadResult, copy?: string) {
    upload.value = {
      ...base,
      phase: 'error',
      percent: null,
      errorTitle: title,
      copyCommand: copy ?? null,
      coreId: result?.errorKind === 'core_missing' ? (result.message ?? null) : null,
      log: result?.log ?? base.log,
      diagnostics: result?.diagnostics ?? [],
    }
  }

  /** Ask (if needed), then compile for the real board and flash it. */
  async function uploadBoard(boardId: string, port: string): Promise<void> {
    if (isUploading.value) return
    const info = boardInfo(boardId)
    if (!info?.fqbn) return
    if (needsConfirm() && !(await askConfirm(info.part.name, port))) return
    rememberPort(boardId, port)

    const base: UploadState = {
      phase: 'compiling',
      boardId,
      boardName: info.part.name,
      boardLabel: info.spec.label,
      port,
      percent: null,
      errorTitle: null,
      copyCommand: null,
      coreId: null,
      log: '',
      diagnostics: [],
    }
    upload.value = base
    editorStore.openBottomTab('code')
    compilerStore.selectBoard(boardId)

    // The monitor on this port is closed during the upload and reopened after (design B3).
    reopenAfterUpload = sessionId !== null && realPort.value === port
    if (reopenAfterUpload) await closeSession()

    const uploadId = `up-${Date.now()}-${++uploadSeq}`
    activeUploadId = uploadId
    try {
      await ensureListening()
      const result = await getHardwareService().upload({
        uploadId,
        fqbn: info.fqbn,
        source: compilerStore.getBoardSource(info.part),
        sketchName: 'sketch.ino',
        port,
      })
      if (result.ok) {
        upload.value = { ...base, phase: 'done', percent: 100, log: result.log }
      } else {
        const text = describeUploadError(result, port)
        const title =
          result.errorKind === 'compile' ? compileErrorTitle(info.part.name, info.fqbn) : text.title
        fail(base, title, result, text.copy)
        if (result.errorKind === 'core_missing' && result.message) {
          offerCoreDownload(result.message, info.fqbn)
        }
      }
    } catch (err) {
      fail(base, err instanceof Error ? err.message : String(err))
    } finally {
      activeUploadId = null
      const again = reopenAfterUpload
      reopenAfterUpload = false
      if (again) void syncSession()
    }
  }

  /** Reuses the existing core download dialog (`install_board_core`). */
  function offerCoreDownload(coreId: string, fqbn: string) {
    const known = compilerStore.installedCores.find((c) => c.id === coreId)
    compilerStore.pendingCorePrompt = {
      coreId: coreId as BoardCoreId,
      displayName: coreId.startsWith('esp32') ? 'ESP32 (real board)' : coreId,
      approxDownloadMb: known?.approxDownloadMb ?? 300,
      fqbn,
    }
  }

  function dismissUpload() {
    if (!isUploading.value) upload.value = null
  }

  function revealDiagnostic(d: CompileDiagnostic) {
    const id = upload.value?.boardId
    if (id) compilerStore.selectBoard(id)
    editorStore.requestCodeReveal(d.line, d.column, id)
  }

  // ---- real serial source ----

  function pushNotice(text: string) {
    const ns = BigInt(Math.max(0, Date.now() - openedAtMs)) * 1_000_000n
    const lines = lineBuffer.pushBytes(new TextEncoder().encode(`${text}\n`), ns)
    realLines.value = lines
  }

  function pushRealData(data: string) {
    const ns = BigInt(Math.max(0, Date.now() - openedAtMs)) * 1_000_000n
    const lines = lineBuffer.pushBytes(new TextEncoder().encode(data), ns)
    realLines.value = lines
    // The last entry is a partial line unless the chunk ended a line; only complete lines go on.
    const complete = data.endsWith('\n') ? lines : lines.slice(0, -1)
    for (const line of complete) {
      if (line.id <= lastEmittedId) continue
      lastEmittedId = line.id
      for (const l of lineListeners) l(line)
    }
  }

  function onRealLine(listener: (line: SerialOutputLine) => void): () => void {
    lineListeners.add(listener)
    return () => lineListeners.delete(listener)
  }

  function clearRealLines() {
    lineBuffer = new SerialLineBuffer(REAL_LINE_LIMIT)
    lastEmittedId = 0
    realLines.value = []
  }

  async function closeSession() {
    const id = sessionId
    sessionId = null
    if (id) {
      try {
        await getHardwareService().serialClose(id)
      } catch {
        // Already closed by the backend.
      }
    }
    if (realStatus.value === 'open') realStatus.value = 'closed'
  }

  /** The port is open exactly while a viewer shows a real source and no upload runs. */
  async function syncSession() {
    const port = realPort.value
    const want = port !== null && viewers > 0 && !isUploading.value && isTauri()
    if (!want) {
      if (sessionId) await closeSession()
      if (!port || viewers === 0) realStatus.value = 'closed'
      return
    }
    if (sessionId || opening) return
    if (!ports.value.some((p) => p.address === port) && realStatus.value === 'waiting') return
    opening = true
    try {
      await ensureListening()
      if (openedAtMs === 0 || realLines.value.length === 0) openedAtMs = Date.now()
      const id = await getHardwareService().serialOpen(port, realBaud.value)
      sessionId = id
      realStatus.value = 'open'
      realError.value = null
    } catch (err) {
      realStatus.value = 'waiting'
      const msg = err instanceof Error ? err.message : String(err)
      realError.value = msg
      startPortPolling()
    } finally {
      opening = false
    }
  }

  async function maybeReconnect() {
    if (realStatus.value !== 'waiting') return
    const port = realPort.value
    if (!port || !ports.value.some((p) => p.address === port)) return
    stopPortPolling()
    realStatus.value = 'closed'
    await syncSession()
  }

  function retainSerial() {
    viewers++
    void syncSession()
  }

  /**
   * Switching Monitor to Plotter unmounts one and mounts the other. Closing the port right away
   * would reopen it and reset an Arduino (DTR), so the release waits a moment for a new viewer.
   */
  function releaseSerial() {
    viewers = Math.max(0, viewers - 1)
    if (viewers > 0) return
    setTimeout(() => void syncSession(), RELEASE_GRACE_MS)
  }

  async function selectSource(next: SerialSource, sketch?: string) {
    const prev = serialSource.value
    if (prev.kind === 'real' && next.kind === 'real' && prev.port === next.port) return
    if (sessionId) await closeSession()
    if (realStatus.value === 'waiting') stopPortPolling()
    serialSource.value = next
    realStatus.value = 'closed'
    realError.value = null
    clearRealLines()
    if (next.kind === 'real') {
      openedAtMs = Date.now()
      realBaud.value = (sketch ? parseSerialBaud(sketch) : null) ?? 9600
      await refreshPorts()
    }
    await syncSession()
  }

  /** Switch the monitor to a real port, with the baud taken from that board's sketch. */
  async function showRealSerial(port: string, boardId?: string) {
    const part = projectStore.project.parts.find(
      (x) => x.id === (boardId ?? compilerStore.resolvedActiveBoard?.id),
    )
    await selectSource(
      { kind: 'real', port },
      part ? compilerStore.getBoardSource(part) : undefined,
    )
  }

  async function setRealBaud(baud: number) {
    realBaud.value = baud
    if (sessionId) await closeSession()
    await syncSession()
  }

  async function resetBoard() {
    if (!sessionId) return
    try {
      await getHardwareService().serialReset(sessionId)
    } catch (err) {
      realError.value = err instanceof Error ? err.message : String(err)
    }
  }

  async function sendReal(text: string): Promise<boolean> {
    if (!sessionId) return false
    try {
      await getHardwareService().serialWrite(sessionId, text)
      return true
    } catch (err) {
      realError.value = err instanceof Error ? err.message : String(err)
      return false
    }
  }

  return {
    settings,
    ports,
    serialPorts,
    portsLoaded,
    portsError,
    upload,
    isUploading,
    confirmRequest,
    serialSource,
    realBaud,
    realStatus,
    realError,
    realLines,
    realPort,
    uploadableBoards,
    setAskBeforeUploading,
    lastPortFor,
    rememberPort,
    refreshPorts,
    startPortPolling,
    stopPortPolling,
    boardInfo,
    uploadBoard,
    answerConfirm,
    dismissUpload,
    revealDiagnostic,
    offerCoreDownload,
    onRealLine,
    clearRealLines,
    retainSerial,
    releaseSerial,
    selectSource,
    showRealSerial,
    setRealBaud,
    resetBoard,
    sendReal,
    dispose,
    // exposed for tests
    _onSerialEvent: onSerialEvent,
    _onUploadEvent: onUploadEvent,
  }
})
