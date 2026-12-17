import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import type {
  BoardCoreId,
  CompileDiagnostic,
  CompileSketchResult,
  InstalledCoreInfo,
  Platform,
  ToolchainProgress,
  ToolchainStatus,
} from '@cirku/ui'
import {
  compileArduinoSketch,
  createSketchCompileCache,
  defaultSketchFor,
  getArduinoBoardSpec,
  hashSketchSource,
  isArduinoBoardPartId,
  validateUploadedHex,
} from '@/services/compilerService'
import {
  findMissingCoreForPart,
  getRequiredCoreForPart,
  parseMissingCoreError,
  type BoardCoreRequirement,
} from '@/services/toolchainService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

export interface BoardBuildState {
  compiledHash: string | null
  hex: string | null
  sizeBytes: number | null
  customHexName: string | null
  lastResult: CompileSketchResult | null
  diagnostics: CompileDiagnostic[]
}

function emptyBuildState(): BoardBuildState {
  return {
    compiledHash: null,
    hex: null,
    sizeBytes: null,
    customHexName: null,
    lastResult: null,
    diagnostics: [],
  }
}

export const useCompilerStore = defineStore('compiler', () => {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()

  const cache = createSketchCompileCache()
  const toolchainStatus = ref<ToolchainStatus | null>(null)
  const toolchainProgress = ref<ToolchainProgress | null>(null)
  const isSettingUpToolchain = ref(false)
  const installedCores = ref<InstalledCoreInfo[]>([])
  const pendingCorePrompt = ref<BoardCoreRequirement | null>(null)
  const dismissedCorePrompts = new Set<BoardCoreId>()
  const activeCoreActionId = ref<BoardCoreId | null>(null)
  const coreActionError = ref<string | null>(null)
  const isCompiling = ref(false)
  const activeBoardId = ref<string | null>(null)
  const boardBuilds = ref<Record<string, BoardBuildState>>({})
  const uploadError = ref<string | null>(null)

  let progressUnlisten: (() => void) | null = null
  let toolchainInitialized = false

  const arduinoBoards = computed<PartInstance[]>(() =>
    projectStore.project.parts.filter((p) => isArduinoBoardPartId(p.partId)),
  )

  const resolvedActiveBoard = computed<PartInstance | null>(() => {
    const boards = arduinoBoards.value
    if (boards.length === 0) return null
    if (activeBoardId.value) {
      const found = boards.find((b) => b.id === activeBoardId.value)
      if (found) return found
    }
    return boards[0] ?? null
  })

  function selectBoard(partInstanceId: string | null) {
    activeBoardId.value = partInstanceId
  }

  function getBuildState(partInstanceId: string): BoardBuildState {
    return boardBuilds.value[partInstanceId] ?? emptyBuildState()
  }

  function getSketchFilePath(part: Pick<PartInstance, 'id'>): string {
    const existingDevice = projectStore.project.devices.find((d) => d.partInstanceId === part.id)
    if (existingDevice) return existingDevice.mainFile
    return `${part.id}/sketch.ino`
  }

  function ensureBoardSketch(part: Pick<PartInstance, 'id' | 'partId'>): {
    path: string
    content: string
  } {
    const mainFile = getSketchFilePath(part)
    projectStore.ensureDeviceSketch(part.id, 'arduino', mainFile, defaultSketchFor(part.partId))
    const file = projectStore.project.files.find((f) => f.path === mainFile)
    return {
      path: mainFile,
      content: file?.content ?? defaultSketchFor(part.partId),
    }
  }

  function getBoardSource(part: Pick<PartInstance, 'id' | 'partId'>): string {
    const mainFile = getSketchFilePath(part)
    const file = projectStore.project.files.find((f) => f.path === mainFile)
    return file?.content ?? defaultSketchFor(part.partId)
  }

  function updateBoardSource(part: Pick<PartInstance, 'id' | 'partId'>, content: string) {
    const { path } = ensureBoardSketch(part)
    projectStore.setFileContent(path, content)
    // Editing code clears any previously uploaded custom .hex override so next Run recompiles
    const prev = boardBuilds.value[part.id]
    if (prev?.customHexName) {
      boardBuilds.value = {
        ...boardBuilds.value,
        [part.id]: {
          ...prev,
          customHexName: null,
          compiledHash: null,
        },
      }
    }
  }

  function needsCompile(part: Pick<PartInstance, 'id' | 'partId'>): boolean {
    const spec = getArduinoBoardSpec(part.partId)
    if (!spec) return false
    const state = boardBuilds.value[part.id]
    if (state?.customHexName && state.hex) return false
    const currentHash = hashSketchSource(spec.fqbn, getBoardSource(part))
    return !state || !state.hex || state.compiledHash !== currentHash
  }

  async function initToolchain(platform: Platform): Promise<void> {
    if (toolchainInitialized) return
    toolchainInitialized = true
    try {
      progressUnlisten = await platform.onToolchainProgress((progress) => {
        toolchainProgress.value = progress
        if (progress.stage === 'ready' || progress.percent >= 100) {
          isSettingUpToolchain.value = false
          setTimeout(() => {
            toolchainProgress.value = null
          }, 1200)
        } else {
          isSettingUpToolchain.value = true
        }
      })

      const initial = await platform.getToolchainStatus()
      toolchainStatus.value = initial
      if (!initial.ready && !initial.error) {
        isSettingUpToolchain.value = true
        toolchainStatus.value = await platform.ensureAvrToolchain()
        isSettingUpToolchain.value = false
        toolchainProgress.value = null
      }
      await refreshInstalledCores(platform)
    } catch (err) {
      isSettingUpToolchain.value = false
      toolchainProgress.value = null
      toolchainStatus.value = {
        ready: false,
        avrVersion: null,
        cliVersion: null,
        offline: true,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async function compileBoard(
    platform: Platform,
    partInstanceId: string,
  ): Promise<CompileSketchResult> {
    const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
    if (!part) {
      throw new Error(`Board "${partInstanceId}" not found.`)
    }
    const spec = getArduinoBoardSpec(part.partId)
    if (!spec) {
      throw new Error(`Part "${part.name}" does not support Arduino AVR compilation.`)
    }

    const { content } = ensureBoardSketch(part)
    const sourceHash = hashSketchSource(spec.fqbn, content)

    isCompiling.value = true
    uploadError.value = null
    try {
      // A missing or cut-off download opens the download dialog instead of a failing compile.
      const missing = await requireCoreForCompile(platform, part.partId)
      if (missing) {
        throw new Error(
          `The ${missing.displayName} compiler is not installed. Download it to compile this board.`,
        )
      }
      const result = await compileArduinoSketch({
        platform,
        fqbn: spec.fqbn,
        source: content,
        sketchName: 'sketch.ino',
        cache,
      })

      boardBuilds.value = {
        ...boardBuilds.value,
        [part.id]: {
          compiledHash: result.success ? sourceHash : null,
          hex: result.success ? result.hex : null,
          sizeBytes: result.sizeBytes,
          customHexName: null,
          lastResult: result,
          diagnostics: result.diagnostics,
        },
      }

      editorStore.setCompilerProblems(
        part.id,
        result.diagnostics.map((d, idx) => ({
          id: `compile:${part.id}:${idx}:${d.line}:${d.column}`,
          partInstanceId: part.id,
          file: d.file,
          line: d.line,
          column: d.column,
          severity: d.severity,
          message: `${part.name} (${d.file}:${d.line}): ${d.message}`,
        })),
      )

      if (result.success) {
        toolchainStatus.value = await platform.getToolchainStatus()
      }

      return result
    } catch (err) {
      let message = err instanceof Error ? err.message : String(err)
      const missingCore = parseMissingCoreError(message)
      if (missingCore) {
        // The backend found the download missing or incomplete (it cleans up a cut-off one).
        message = missingCore.text
        await refreshInstalledCores(platform)
        const req = getRequiredCoreForPart(part.partId)
        if (req) {
          coreActionError.value = null
          pendingCorePrompt.value = req
        }
      }
      const fallbackResult: CompileSketchResult = {
        success: false,
        cached: false,
        durationMs: 0,
        hex: null,
        sizeBytes: null,
        diagnostics: [
          {
            file: 'sketch.ino',
            line: 1,
            column: 1,
            severity: 'error',
            message,
          },
        ],
        stdout: '',
        stderr: message,
      }
      boardBuilds.value = {
        ...boardBuilds.value,
        [part.id]: {
          compiledHash: null,
          hex: null,
          sizeBytes: null,
          customHexName: null,
          lastResult: fallbackResult,
          diagnostics: fallbackResult.diagnostics,
        },
      }
      editorStore.setCompilerProblems(part.id, [
        {
          id: `compile:${part.id}:fatal`,
          partInstanceId: part.id,
          file: 'sketch.ino',
          line: 1,
          column: 1,
          severity: 'error',
          message: `${part.name}: ${message}`,
        },
      ])
      return fallbackResult
    } finally {
      isCompiling.value = false
    }
  }

  async function uploadHexForBoard(platform: Platform, partInstanceId: string): Promise<boolean> {
    uploadError.value = null
    const selectedPath = await platform.openFileDialog({
      title: 'Upload compiled Intel HEX firmware',
      filters: [{ name: 'Intel HEX', extensions: ['hex'] }],
    })
    if (!selectedPath) return false
    const hexText = await platform.readTextFile(selectedPath)
    return loadCustomHexForBoard(partInstanceId, hexText, selectedPath)
  }

  function loadCustomHexForBoard(
    partInstanceId: string,
    hexText: string,
    fileName = 'firmware.hex',
  ): boolean {
    const check = validateUploadedHex(hexText)
    if (!check.ok) {
      uploadError.value = check.error
      return false
    }
    const baseName = fileName.split(/[/\\]/).pop() || fileName
    const result: CompileSketchResult = {
      success: true,
      cached: false,
      durationMs: 0,
      hex: hexText,
      sizeBytes: check.sizeBytes,
      diagnostics: [],
      stdout: '',
      stderr: '',
    }
    boardBuilds.value = {
      ...boardBuilds.value,
      [partInstanceId]: {
        compiledHash: `custom:${baseName}`,
        hex: hexText,
        sizeBytes: check.sizeBytes,
        customHexName: baseName,
        lastResult: result,
        diagnostics: [],
      },
    }
    editorStore.setCompilerProblems(partInstanceId, [])
    return true
  }

  async function refreshInstalledCores(platform: Platform): Promise<void> {
    try {
      installedCores.value = await platform.listInstalledCores()
    } catch {
      // Non-fatal: Settings dialog will retry on open.
    }
  }

  /**
   * Before a compile: refreshes the installed list (which also cleans up cut-off installs) and,
   * if the board needs a download that is missing, opens the download dialog, even if it was
   * dismissed earlier. Returns the missing requirement, or null.
   */
  async function requireCoreForCompile(
    platform: Platform,
    partId: string,
  ): Promise<BoardCoreRequirement | null> {
    await refreshInstalledCores(platform)
    if (installedCores.value.length === 0) return null
    const missing = findMissingCoreForPart(partId, installedCores.value)
    if (missing) {
      coreActionError.value = null
      pendingCorePrompt.value = missing
    }
    return missing
  }

  function checkMissingCoreForPart(partId: string): boolean {
    if (installedCores.value.length === 0) return false
    const missing = findMissingCoreForPart(partId, installedCores.value)
    if (!missing || dismissedCorePrompts.has(missing.coreId)) return false
    coreActionError.value = null
    pendingCorePrompt.value = missing
    return true
  }

  function dismissCorePrompt() {
    if (pendingCorePrompt.value) {
      dismissedCorePrompts.add(pendingCorePrompt.value.coreId)
    }
    pendingCorePrompt.value = null
    coreActionError.value = null
  }

  async function installCore(platform: Platform, coreId: BoardCoreId): Promise<boolean> {
    activeCoreActionId.value = coreId
    coreActionError.value = null
    try {
      await platform.installBoardCore(coreId)
      await refreshInstalledCores(platform)
      toolchainStatus.value = await platform.getToolchainStatus()
      return true
    } catch (err) {
      coreActionError.value = err instanceof Error ? err.message : String(err)
      return false
    } finally {
      activeCoreActionId.value = null
    }
  }

  async function updateCore(platform: Platform, coreId: BoardCoreId): Promise<boolean> {
    activeCoreActionId.value = coreId
    coreActionError.value = null
    try {
      await platform.updateBoardCore(coreId)
      await refreshInstalledCores(platform)
      return true
    } catch (err) {
      coreActionError.value = err instanceof Error ? err.message : String(err)
      return false
    } finally {
      activeCoreActionId.value = null
    }
  }

  async function removeCore(platform: Platform, coreId: BoardCoreId): Promise<boolean> {
    activeCoreActionId.value = coreId
    coreActionError.value = null
    try {
      await platform.removeBoardCore(coreId)
      await refreshInstalledCores(platform)
      toolchainStatus.value = await platform.getToolchainStatus()
      return true
    } catch (err) {
      coreActionError.value = err instanceof Error ? err.message : String(err)
      return false
    } finally {
      activeCoreActionId.value = null
    }
  }

  function resetAllBuilds() {
    boardBuilds.value = {}
    uploadError.value = null
  }

  function dispose() {
    progressUnlisten?.()
    progressUnlisten = null
    toolchainInitialized = false
  }

  return {
    toolchainStatus,
    toolchainProgress,
    isSettingUpToolchain,
    installedCores,
    pendingCorePrompt,
    activeCoreActionId,
    coreActionError,
    isCompiling,
    activeBoardId,
    arduinoBoards,
    resolvedActiveBoard,
    boardBuilds,
    uploadError,
    selectBoard,
    getBuildState,
    getSketchFilePath,
    ensureBoardSketch,
    getBoardSource,
    updateBoardSource,
    needsCompile,
    initToolchain,
    refreshInstalledCores,
    checkMissingCoreForPart,
    requireCoreForCompile,
    dismissCorePrompt,
    installCore,
    updateCore,
    removeCore,
    compileBoard,
    uploadHexForBoard,
    loadCustomHexForBoard,
    resetAllBuilds,
    dispose,
  }
})
