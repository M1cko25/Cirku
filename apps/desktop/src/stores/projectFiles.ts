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
import { usePrivacyStore } from '@/stores/privacy'
import { useRealNetStore } from '@/stores/realNet'
import { clearForeignRealNetwork } from '@/services/realNet/settings'
import { getTemplate } from '@/services/templates'
import type { TemplateId } from '@/types/templates'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type { ProjectDocument } from '@cirku/project-format'
import type {
  MissingRecentPromptState,
  OpenFileError,
  RecentFileEntry,
  RecoverySnapshot,
  SaveStatus,
  UnsavedPromptChoice,
  UnsavedPromptState,
  ReadOnlyShareInfo,
} from '@/types/projectFile'

export const useProjectFilesStore = defineStore('projectFiles', () => {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const customPartsStore = useCustomPartsStore()

  const currentFilePath = ref<string | null>(null)
  const isSaving = ref(false)
  /** What opening a project is doing right now (the loading logo shows it), else null. */
  const loadingStep = ref<string | null>(null)
  const saveError = ref<string | null>(null)
  const recentFiles = ref<RecentFileEntry[]>([])
  const unsavedPrompt = shallowRef<UnsavedPromptState | null>(null)
  const openError = shallowRef<OpenFileError | null>(null)
  const missingRecentPrompt = shallowRef<MissingRecentPromptState | null>(null)
  const recoveryPrompt = shallowRef<RecoverySnapshot | null>(null)
  /** Set while a shared project is open read-only (step 4.5): Save is replaced by Remix. */
  const readOnlyShare = shallowRef<ReadOnlyShareInfo | null>(null)
  /** Bumped when Save is pressed on a read-only project (the banner points at Remix). */
  const readOnlySaveAttempts = ref(0)
  /** The New project dialog (blank or a starter template, step 7.1). */
  const newProjectOpen = ref(false)

  let lastBackedUpVersion = -1

  /** Runs after every successful local save (cloud sync hooks in here, step 4.3). */
  type AfterSaveHook = (saved: { path: string; document: ProjectDocument }) => void
  const afterSaveHooks = new Set<AfterSaveHook>()
  function onAfterSave(hook: AfterSaveHook): () => void {
    afterSaveHooks.add(hook)
    return () => afterSaveHooks.delete(hook)
  }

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
    // A read-only shared project has no file; World panel experiments are simply dropped.
    if (!projectStore.isDirty || readOnlyShare.value) return true
    // Dialogs at the same level stack in mount order, so the save prompt would open hidden
    // behind the New project dialog (only the dimmed backdrop showed). Hide it while asking.
    const hadNewProjectDialog = newProjectOpen.value
    newProjectOpen.value = false
    const choice = await askUnsavedChanges()
    if (choice === 'cancel') {
      newProjectOpen.value = hadNewProjectDialog
      return false
    }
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
      const document = customPartsStore.withEmbeddedParts(projectStore.project)
      await writeProjectFile(platform, targetPath, document)
      currentFilePath.value = targetPath
      projectStore.markSaved()
      lastBackedUpVersion = projectStore.version
      await clearRecoveryBackup(platform)
      try {
        recentFiles.value = await recordRecentFile(platform, targetPath)
      } catch {
        // Updating the recent list should not fail an already completed save.
      }
      for (const hook of afterSaveHooks) hook({ path: targetPath, document })
      return true
    } catch (err) {
      saveError.value = toErrorMessage(err)
      return false
    } finally {
      isSaving.value = false
    }
  }

  function leaveReadOnly() {
    readOnlyShare.value = null
    projectStore.setReadOnly(false)
  }

  /** Opens a shared project read-only (step 4.5): no file, Save is replaced by Remix. */
  async function openReadOnlyShare(
    platform: Platform,
    doc: ProjectDocument,
    info: ReadOnlyShareInfo,
  ): Promise<boolean> {
    if (!(await confirmDiscardIfDirty(platform))) return false
    customPartsStore.registerEmbedded(doc)
    projectStore.load(clearForeignRealNetwork(doc).doc)
    useRealNetStore().foreignBanner = true
    projectStore.setReadOnly(true)
    readOnlyShare.value = info
    editorStore.selectPart(null)
    editorStore.cancelPlacing()
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
    currentFilePath.value = null
    saveError.value = null
    lastBackedUpVersion = projectStore.version
    return true
  }

  async function saveProject(platform: Platform): Promise<boolean> {
    if (readOnlyShare.value) {
      readOnlySaveAttempts.value++
      return false
    }
    if (!currentFilePath.value) {
      return saveProjectAs(platform)
    }
    return writeToPath(platform, currentFilePath.value)
  }

  async function saveProjectAs(platform: Platform): Promise<boolean> {
    if (readOnlyShare.value) {
      readOnlySaveAttempts.value++
      return false
    }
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
    leaveReadOnly()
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

  /** A starter template opens as unsaved changes, like a remix (step 7.1). */
  async function newProjectFromTemplate(platform: Platform, id: TemplateId): Promise<boolean> {
    const template = getTemplate(id)
    if (!template) return false
    const doc = clearForeignRealNetwork(
      template.build({ id: crypto.randomUUID(), now: new Date().toISOString() }),
    ).doc
    const opened = await openUnsavedDocument(platform, doc)
    if (opened) {
      newProjectOpen.value = false
      useRealNetStore().foreignBanner = true
      usePrivacyStore().track('project_from_template', { template: id })
    }
    return opened
  }

  async function openProjectPath(
    platform: Platform,
    path: string,
    options: { skipUnsavedPrompt?: boolean; preserveRecovery?: boolean } = {},
  ): Promise<boolean> {
    if (!options.skipUnsavedPrompt && !(await confirmDiscardIfDirty(platform))) {
      return false
    }
    loadingStep.value = 'Reading the project…'
    try {
      return await loadProjectFromPath(platform, path, options)
    } finally {
      loadingStep.value = null
    }
  }

  async function loadProjectFromPath(
    platform: Platform,
    path: string,
    options: { preserveRecovery?: boolean },
  ): Promise<boolean> {
    const result = await readProjectFile(platform, path)
    if (!result.ok) {
      openError.value = result.error
      return false
    }
    loadingStep.value = 'Loading models…'
    leaveReadOnly()
    customPartsStore.registerEmbedded(result.project)
    projectStore.load(result.project)
    useRealNetStore().foreignBanner = false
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

  /** Opens a document that has no file yet (a cloud version copy, a remix): unsaved changes. */
  async function openUnsavedDocument(platform: Platform, doc: ProjectDocument): Promise<boolean> {
    if (!(await confirmDiscardIfDirty(platform))) return false
    leaveReadOnly()
    customPartsStore.registerEmbedded(doc)
    projectStore.load(doc, { dirty: true })
    useRealNetStore().foreignBanner = false
    editorStore.selectPart(null)
    editorStore.cancelPlacing()
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
    currentFilePath.value = null
    saveError.value = null
    lastBackedUpVersion = -1
    return true
  }

  /** Writes a document to a path and opens it (Open from cloud, Use the cloud one). */
  async function writeAndOpen(
    platform: Platform,
    path: string,
    doc: ProjectDocument,
    options: { skipUnsavedPrompt?: boolean } = {},
  ): Promise<boolean> {
    if (!options.skipUnsavedPrompt && !(await confirmDiscardIfDirty(platform))) return false
    await writeProjectFile(platform, path, doc, doc.updatedAt)
    return openProjectPath(platform, path, { skipUnsavedPrompt: true })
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
    leaveReadOnly()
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
    if (!projectStore.isDirty || recoveryPrompt.value || readOnlyShare.value) return false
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
    loadingStep,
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
    readOnlyShare,
    readOnlySaveAttempts,
    openReadOnlyShare,
    leaveReadOnly,
    onAfterSave,
    openUnsavedDocument,
    writeAndOpen,
    confirmDiscardIfDirty,
    refreshRecentFiles,
    saveProject,
    saveProjectAs,
    newProject,
    newProjectOpen,
    openNewProjectDialog: () => (newProjectOpen.value = true),
    closeNewProjectDialog: () => (newProjectOpen.value = false),
    newProjectFromTemplate,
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
