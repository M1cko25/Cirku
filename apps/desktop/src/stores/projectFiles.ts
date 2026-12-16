import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Platform } from '@cirku/ui'
import {
  clearRecentFiles,
  clearRecoveryBackup,
  extractFileName,
  formatWindowTitle,
  loadRecentFiles,
  loadRecoveryBackup,
  pickOpenProjectPath,
  pickSaveProjectPath,
  readProjectFile,
  recordRecentFile,
  removeRecentFile,
  saveRecoveryBackup,
  toErrorMessage,
  writeProjectFile,
} from '@/services/projectFileService'
import { buildOccupancyProblems } from '@/services/wireService'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type {
  MissingRecentPromptState,
  OpenFileError,
  RecentFileEntry,
  RecoverySnapshot,
  SaveStatus,
  UnsavedPromptChoice,
  UnsavedPromptState,
} from '@/types/projectFile'

export const useProjectFilesStore = defineStore('projectFiles', () => {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const customPartsStore = useCustomPartsStore()

  const currentFilePath = ref<string | null>(null)
  const isSaving = ref(false)
  const saveError = ref<string | null>(null)
  const recentFiles = ref<RecentFileEntry[]>([])
  const unsavedPrompt = shallowRef<UnsavedPromptState | null>(null)
  const openError = shallowRef<OpenFileError | null>(null)
  const missingRecentPrompt = shallowRef<MissingRecentPromptState | null>(null)
  const recoveryPrompt = shallowRef<RecoverySnapshot | null>(null)

  let lastBackedUpVersion = -1

  const currentFileName = computed(() =>
    currentFilePath.value ? extractFileName(currentFilePath.value) : null,
  )

  const displayTitle = computed(() => currentFileName.value ?? projectStore.project.name)

  const saveStatus = computed<SaveStatus>(() => {
    if (isSaving.value) return 'saving'
    if (saveError.value) return 'error'
    if (projectStore.isDirty) return 'dirty'
    return 'saved'
  })

  const windowTitle = computed(() =>
    formatWindowTitle(projectStore.project.name, projectStore.isDirty),
  )

  const canRevealInFolder = computed(() => currentFilePath.value !== null)

  function askUnsavedChanges(): Promise<UnsavedPromptChoice> {
    if (unsavedPrompt.value) {
      return Promise.resolve('cancel')
    }
    return new Promise<UnsavedPromptChoice>((resolve) => {
      unsavedPrompt.value = {
        projectName: projectStore.project.name,
        resolve,
      }
    })
  }

  function resolveUnsavedPrompt(choice: UnsavedPromptChoice) {
    const prompt = unsavedPrompt.value
    if (!prompt) return
    unsavedPrompt.value = null
    prompt.resolve(choice)
  }

  async function confirmDiscardIfDirty(platform: Platform): Promise<boolean> {
    if (!projectStore.isDirty) return true
    const choice = await askUnsavedChanges()
    if (choice === 'cancel') return false
    if (choice === 'dont-save') return true
    return saveProject(platform)
  }

  async function refreshRecentFiles(platform: Platform): Promise<RecentFileEntry[]> {
    recentFiles.value = await loadRecentFiles(platform)
    return recentFiles.value
  }

  async function writeToPath(platform: Platform, targetPath: string): Promise<boolean> {
    if (isSaving.value) return false
    isSaving.value = true
    saveError.value = null
    try {
      await writeProjectFile(
        platform,
        targetPath,
        customPartsStore.withEmbeddedParts(projectStore.project),
      )
      currentFilePath.value = targetPath
      projectStore.markSaved()
      lastBackedUpVersion = projectStore.version
      await clearRecoveryBackup(platform)
      try {
        recentFiles.value = await recordRecentFile(platform, targetPath)
      } catch {
        // Updating the recent list should not fail an already completed save.
      }
      return true
    } catch (err) {
      saveError.value = toErrorMessage(err)
      return false
    } finally {
      isSaving.value = false
    }
  }

  async function saveProject(platform: Platform): Promise<boolean> {
    if (!currentFilePath.value) {
      return saveProjectAs(platform)
    }
    return writeToPath(platform, currentFilePath.value)
  }

  async function saveProjectAs(platform: Platform): Promise<boolean> {
    const chosen = await pickSaveProjectPath(
      platform,
      projectStore.project.name,
      currentFilePath.value,
    )
    if (!chosen) return false
    return writeToPath(platform, chosen)
  }

  async function newProject(platform: Platform): Promise<boolean> {
    if (!(await confirmDiscardIfDirty(platform))) return false
    projectStore.reset()
    editorStore.selectPart(null)
    editorStore.cancelPlacing()
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
    currentFilePath.value = null
    saveError.value = null
    lastBackedUpVersion = projectStore.version
    await clearRecoveryBackup(platform)
    return true
  }

  async function openProjectPath(
    platform: Platform,
    path: string,
    options: { skipUnsavedPrompt?: boolean; preserveRecovery?: boolean } = {},
  ): Promise<boolean> {
    if (!options.skipUnsavedPrompt && !(await confirmDiscardIfDirty(platform))) {
      return false
    }
    const result = await readProjectFile(platform, path)
    if (!result.ok) {
      openError.value = result.error
      return false
    }
    customPartsStore.registerEmbedded(result.project)
    projectStore.load(result.project)
    editorStore.selectPart(null)
    editorStore.cancelPlacing()
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
    currentFilePath.value = path
    saveError.value = null
    lastBackedUpVersion = projectStore.version
    if (!options.preserveRecovery) {
      await clearRecoveryBackup(platform)
    }
    try {
      recentFiles.value = await recordRecentFile(platform, path)
    } catch {
      // Non-fatal.
    }
    return true
  }

  async function openProjectDialog(platform: Platform): Promise<boolean> {
    if (!(await confirmDiscardIfDirty(platform))) return false
    const chosen = await pickOpenProjectPath(platform, currentFilePath.value)
    if (!chosen) return false
    return openProjectPath(platform, chosen, { skipUnsavedPrompt: true })
  }

  async function openRecentEntry(platform: Platform, entry: RecentFileEntry): Promise<boolean> {
    const latest = await refreshRecentFiles(platform)
    const match = latest.find((item) => item.path === entry.path) ?? entry
    if (match.missing) {
      missingRecentPrompt.value = { entry: match }
      return false
    }
    return openProjectPath(platform, match.path)
  }

  async function confirmRemoveMissingRecent(platform: Platform): Promise<void> {
    const prompt = missingRecentPrompt.value
    if (!prompt) return
    missingRecentPrompt.value = null
    recentFiles.value = await removeRecentFile(platform, prompt.entry.path)
  }

  function dismissMissingRecent() {
    missingRecentPrompt.value = null
  }

  async function clearRecent(platform: Platform): Promise<void> {
    recentFiles.value = await clearRecentFiles(platform)
  }

  function dismissOpenError() {
    openError.value = null
  }

  async function revealCurrentInFolder(platform: Platform): Promise<void> {
    if (!currentFilePath.value) return
    try {
      await platform.revealInFolder(currentFilePath.value)
    } catch (err) {
      openError.value = {
        kind: 'read-failed',
        title: "Couldn't open folder",
        message: "The project's folder could not be opened.",
        detail: toErrorMessage(err),
      }
    }
  }

  async function checkStartupRecovery(platform: Platform): Promise<RecoverySnapshot | null> {
    const snapshot = await loadRecoveryBackup(platform)
    recoveryPrompt.value = snapshot
    return snapshot
  }

  async function restoreRecovery(platform: Platform): Promise<void> {
    const snapshot = recoveryPrompt.value
    if (!snapshot) return
    recoveryPrompt.value = null
    customPartsStore.registerEmbedded(snapshot.project)
    projectStore.load(snapshot.project, { dirty: true })
    editorStore.selectPart(null)
    editorStore.cancelPlacing()
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
    // Open as unsaved changes so the user chooses where to save it.
    currentFilePath.value = null
    saveError.value = null
    lastBackedUpVersion = projectStore.version
    try {
      await saveRecoveryBackup(
        platform,
        customPartsStore.withEmbeddedParts(projectStore.project),
        null,
      )
    } catch {
      // Non-fatal: the previous backup remains on disk.
    }
  }

  async function discardRecovery(platform: Platform): Promise<void> {
    recoveryPrompt.value = null
    await clearRecoveryBackup(platform)
  }

  async function writeAutosaveIfDirty(platform: Platform): Promise<boolean> {
    if (!projectStore.isDirty || recoveryPrompt.value) return false
    if (projectStore.version === lastBackedUpVersion) return false
    try {
      await saveRecoveryBackup(
        platform,
        customPartsStore.withEmbeddedParts(projectStore.project),
        currentFilePath.value,
      )
      lastBackedUpVersion = projectStore.version
      return true
    } catch {
      return false
    }
  }

  async function handleCloseRequest(platform: Platform): Promise<boolean> {
    const allowed = await confirmDiscardIfDirty(platform)
    if (!allowed) return false
    await clearRecoveryBackup(platform)
    return true
  }

  async function quitApp(platform: Platform): Promise<boolean> {
    const allowed = await handleCloseRequest(platform)
    if (!allowed) return false
    await platform.closeWindow()
    return true
  }

  return {
    currentFilePath,
    currentFileName,
    displayTitle,
    isSaving,
    saveError,
    saveStatus,
    windowTitle,
    canRevealInFolder,
    recentFiles,
    unsavedPrompt,
    openError,
    missingRecentPrompt,
    recoveryPrompt,
    resolveUnsavedPrompt,
    refreshRecentFiles,
    saveProject,
    saveProjectAs,
    newProject,
    openProjectPath,
    openProjectDialog,
    openRecentEntry,
    confirmRemoveMissingRecent,
    dismissMissingRecent,
    clearRecent,
    dismissOpenError,
    revealCurrentInFolder,
    checkStartupRecovery,
    restoreRecovery,
    discardRecovery,
    writeAutosaveIfDirty,
    handleCloseRequest,
    quitApp,
  }
})
