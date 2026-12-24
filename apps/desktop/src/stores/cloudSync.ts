import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Platform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import type { ProjectDocument } from '@cirku/project-format'
import {
  asLocalCopy,
  AssetMissingError,
  deleteCloudProject,
  fetchStorageUsed,
  fetchVersionDocument,
  formatBytes,
  listCloudProjects,
  listVersions,
  loadSyncMap,
  parseCloudDocument,
  renameCloudProject,
  saveProjectVersion,
  saveSyncMap,
  syncKey,
  type CloudProjectRow,
  type CloudSyncEntry,
  type CloudSyncMap,
  type CloudVersionRow,
} from '@/services/cloud/cloudProjectsService'
import { uploadProjectThumbnail } from '@/services/cloud/cloudAssetsService'
import { requestStorageCleanup } from '@/services/cloud/storageCleanupService'
import { assertDocumentSize, CLOUD_LIMITS, isLimitError } from '@/services/cloud/cloudLimits'
import {
  cloudDocumentHash,
  fromCloudDocument,
  toCloudDocument,
} from '@/services/cloud/cloudDocument'
import { captureViewportThumbnail } from '@/services/viewportCapture'
import { cloudErrorMessage, getSupabase, isOfflineError } from '@/services/cloud/supabaseService'
import {
  buildDefaultSavePath,
  extractFolderPath,
  pickSaveProjectPath,
  readProjectFile,
  sanitizeFileName,
  writeProjectFile,
} from '@/services/projectFileService'
import { useAuthStore } from '@/stores/auth'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { aiVersionSuffix, useProjectStore } from '@/stores/project'
import { useToastsStore } from '@/stores/toasts'

/** Cloud icon state next to "Saved" (Accounts and Cloud v1, section B). */
export type SyncState = 'none' | 'local-only' | 'syncing' | 'synced' | 'offline' | 'error'
export type ConflictChoice = 'keep-mine' | 'use-cloud' | 'keep-both' | 'cancel'

export interface ConflictPrompt {
  projectName: string
  deviceName: string
  changedAt: string
  resolve: (choice: ConflictChoice) => void
}

export interface KeepPrompt {
  projectName: string
  resolve: (keep: boolean) => void
}

const RETRY_MS = 30_000
/** How many sent but unconfirmed versions are remembered per project. */
const MAX_UNCONFIRMED = 5

/**
 * Cloud save and sync (step 4.3). The local `.cirku` file is the source of truth: Save writes it
 * first, then (signed in, project kept in the cloud) stores a new cloud version. Signed out,
 * nothing here runs.
 */
export const useCloudSyncStore = defineStore('cloudSync', () => {
  const auth = useAuthStore()
  const filesStore = useProjectFilesStore()
  const projectStore = useProjectStore()

  const syncState = ref<SyncState>('none')
  const syncError = ref<string | null>(null)
  const keepPrompt = shallowRef<KeepPrompt | null>(null)
  const conflictPrompt = shallowRef<ConflictPrompt | null>(null)
  /** The last sync stopped at a conflict question that was closed without an answer. */
  const conflictUnanswered = ref(false)
  const projectSettingsOpen = ref(false)

  const openDialogOpen = ref(false)
  const projects = ref<CloudProjectRow[]>([])
  const projectsLoading = ref(false)
  const projectsError = ref<string | null>(null)
  const busyProjectId = ref<string | null>(null)

  const historyProject = shallowRef<CloudProjectRow | null>(null)
  const versions = ref<CloudVersionRow[]>([])
  const versionsLoading = ref(false)
  const versionsError = ref<string | null>(null)

  const storageUsedBytes = ref<number | null>(null)

  /**
   * For the sign-out confirmation (Accounts and Cloud v1, section A): the project store counts edits
   * in `editCount` (commands, undo/redo, code edits; not camera moves or saves). We remember the
   * count at the last successful sync of the open project, or when it was opened if it is not known
   * to be synced.
   */
  const syncedEditCount = ref<number | null>(null)
  const openedEditCount = ref(0)
  /** `userId:projectId` the two counts above belong to; they reset only when it changes. */
  let editCountKey: string | null = null
  /** Edit count at the time each saved document was written (for retries and conflicts). */
  const savedEditCounts = new WeakMap<ProjectDocument, number>()

  /**
   * Edits to the open project that are not in the cloud yet: edits since its last successful sync
   * (unsaved edits and saves that did not reach the cloud). A save that is still syncing, queued
   * offline or failed counts as at least 1. Projects that are not kept in the cloud count 0.
   */
  const unsyncedChanges = computed(() => {
    if (!auth.isSignedIn) return 0
    const state = syncState.value
    if (state === 'none' || state === 'local-only') return 0
    const base = syncedEditCount.value ?? openedEditCount.value
    const edits = Math.max(0, projectStore.editCount - base)
    return state === 'synced' ? edits : Math.max(edits, 1)
  })

  let syncMap: CloudSyncMap | null = null
  let deviceName: string | null = null
  let pending: { path: string; document: ProjectDocument } | null = null
  let retryTimer: number | null = null
  let initialised = false
  let inflight: Promise<unknown> | null = null

  /** Resolves when the sync started by the last save has finished. */
  async function whenIdle(): Promise<void> {
    while (inflight) await inflight.catch(() => undefined)
  }

  const storageText = computed(() =>
    storageUsedBytes.value === null
      ? null
      : `${formatBytes(storageUsedBytes.value)} of ${formatBytes(CLOUD_LIMITS.storageBytes)}`,
  )

  async function getMap(platform: Platform): Promise<CloudSyncMap> {
    if (!syncMap) syncMap = await loadSyncMap(platform)
    return syncMap
  }

  async function updateEntry(
    platform: Platform,
    localId: string,
    patch: Partial<CloudSyncEntry>,
  ): Promise<CloudSyncEntry> {
    const userId = auth.user?.id
    if (!userId) return {}
    const map = await getMap(platform)
    const key = syncKey(userId, localId)
    const next = { ...(map[key] ?? {}), ...patch }
    map[key] = next
    try {
      await saveSyncMap(platform, map)
    } catch {
      // Non-fatal: the choice is kept for this session.
    }
    return next
  }

  async function entryFor(platform: Platform, localId: string): Promise<CloudSyncEntry> {
    const userId = auth.user?.id
    if (!userId) return {}
    return (await getMap(platform))[syncKey(userId, localId)] ?? {}
  }

  async function getDeviceName(platform: Platform): Promise<string> {
    if (!deviceName) {
      try {
        deviceName = await platform.getDeviceName()
      } catch {
        deviceName = 'This PC'
      }
    }
    return deviceName
  }

  function askKeepInCloud(projectName: string): Promise<boolean> {
    return new Promise((resolve) => {
      keepPrompt.value = { projectName, resolve }
    })
  }

  function resolveKeepPrompt(keep: boolean) {
    const prompt = keepPrompt.value
    keepPrompt.value = null
    prompt?.resolve(keep)
  }

  function askConflict(info: Omit<ConflictPrompt, 'resolve'>): Promise<ConflictChoice> {
    return new Promise((resolve) => {
      conflictPrompt.value = { ...info, resolve }
    })
  }

  function resolveConflict(choice: ConflictChoice) {
    const prompt = conflictPrompt.value
    conflictPrompt.value = null
    prompt?.resolve(choice)
  }

  function scheduleRetry(platform: Platform) {
    if (retryTimer !== null || typeof window === 'undefined') return
    retryTimer = window.setInterval(() => void retryPending(platform), RETRY_MS)
  }

  function clearRetry() {
    if (retryTimer !== null) {
      window.clearInterval(retryTimer)
      retryTimer = null
    }
  }

  async function retryPending(platform: Platform) {
    if (!pending || syncState.value === 'syncing') return
    const job = pending
    // A newer save may go first; this older one must not follow it.
    await enqueuePush(platform, job.path, job.document, () => pending === job)
  }

  function init(platform: Platform) {
    if (initialised) return
    initialised = true
    // Thumbnail of the 3D view for the cloud list and share page (step 4.4).
    afterSyncedHooks.add(async (p, projectId) => {
      const client = getSupabase(p)
      const userId = auth.user?.id
      if (!client || !userId) return
      const png = await captureViewportThumbnail()
      if (png) await uploadProjectThumbnail(client, userId, projectId, png)
    })
    filesStore.onAfterSave(({ path, document }) => {
      const job = afterLocalSave(platform, path, document)
      inflight = job
      void job.finally(() => {
        if (inflight === job) inflight = null
      })
    })
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => void retryPending(platform))
    }
  }

  /** Recomputes the icon for the open project (after open / sign in / sign out). */
  /** Starts counting unsynced edits afresh for a newly opened project or a new user. */
  function openProjectKey() {
    return `${auth.user?.id ?? ''}:${projectStore.project.id}`
  }

  function resetEditCounts(synced: boolean) {
    const key = openProjectKey()
    if (key === editCountKey) return
    editCountKey = key
    openedEditCount.value = projectStore.editCount
    syncedEditCount.value = synced ? projectStore.editCount : null
  }

  async function refreshStateForOpenProject(platform: Platform) {
    if (!auth.isSignedIn) {
      syncState.value = 'none'
      resetEditCounts(false)
      return
    }
    const entry = await entryFor(platform, projectStore.project.id)
    if (entry.keepInCloud === false) syncState.value = 'local-only'
    else if (entry.keepInCloud && entry.baseVersionId) syncState.value = 'synced'
    else syncState.value = 'none'
    syncError.value = null
    resetEditCounts(syncState.value === 'synced')
  }

  async function afterLocalSave(platform: Platform, path: string, document: ProjectDocument) {
    if (projectStore.project.id === document.id)
      savedEditCounts.set(document, projectStore.editCount)
    if (!auth.isSignedIn || filesStore.readOnlyShare) return
    let entry = await entryFor(platform, document.id)
    if (entry.keepInCloud === undefined) {
      const keep = await askKeepInCloud(document.name)
      entry = await updateEntry(platform, document.id, { keepInCloud: keep })
    }
    if (!entry.keepInCloud) {
      syncState.value = 'local-only'
      return
    }
    await pushVersion(platform, path, document)
  }

  /** Tail of the push queue (never rejects). */
  let pushQueue: Promise<unknown> = Promise.resolve()
  /** Goes up when a conflict replaces the project's file; pushes queued before that are dropped. */
  const replacedCounts = new Map<string, number>()

  /**
   * Pushes run one at a time. A second push that starts before the first one has stored its new
   * base version would conflict with this PC's own save (ADR-112).
   */
  function enqueuePush(
    platform: Platform,
    path: string,
    document: ProjectDocument,
    isWanted: () => boolean = () => true,
  ): Promise<boolean> {
    const replaced = replacedCounts.get(document.id)
    const job = pushQueue.then(() =>
      isWanted() && replacedCounts.get(document.id) === replaced
        ? pushNow(platform, path, document)
        : false,
    )
    pushQueue = job.catch(() => undefined)
    return job
  }

  /** Stores a new cloud version of a saved local file. Handles conflicts and offline. */
  function pushVersion(
    platform: Platform,
    path: string,
    document: ProjectDocument,
  ): Promise<boolean> {
    return enqueuePush(platform, path, document)
  }

  /** True when the cloud version is one this PC sent, but whose answer never arrived. */
  async function isOwnVersion(
    client: CirkuSupabase,
    versionId: string,
    sentHashes: string[],
  ): Promise<boolean> {
    try {
      const cloudDoc = await fetchVersionDocument(client, versionId)
      return sentHashes.includes(await cloudDocumentHash(cloudDoc))
    } catch {
      return false // Not sure: ask.
    }
  }

  /** The push itself. Only the queue and the conflict handler (already in the queue) call it. */
  async function pushNow(
    platform: Platform,
    path: string,
    document: ProjectDocument,
    force = false,
  ): Promise<boolean> {
    const client = getSupabase(platform)
    const userId = auth.user?.id
    if (!client || !userId) return false
    syncState.value = 'syncing'
    syncError.value = null
    conflictUnanswered.value = false
    try {
      let entry = await entryFor(platform, document.id)
      const save = async (forceUpload: boolean) => {
        const cloudDoc = await toCloudDocument(
          platform,
          client,
          document,
          userId,
          entry.projectId ?? null,
          { forceUpload },
        )
        assertDocumentSize(JSON.stringify(cloudDoc))
        // Remember what is sent until the answer arrives (it can get lost after the cloud saved it).
        const hash = await cloudDocumentHash(cloudDoc)
        const others = (entry.unconfirmed ?? []).filter((h) => h !== hash)
        entry = await updateEntry(platform, document.id, {
          unconfirmed: [...others, hash].slice(-MAX_UNCONFIRMED),
        })
        return saveProjectVersion(client, {
          localId: document.id,
          title: document.name,
          document: cloudDoc,
          deviceName:
            (await getDeviceName(platform)) +
            (projectStore.aiEditedSinceSync ? aiVersionSuffix(projectStore.aiEditedBy) : ''),
          baseVersionId: entry.baseVersionId ?? null,
          force,
          remixedFromSlug: entry.projectId ? undefined : entry.remixedFromSlug,
        })
      }
      let result: Awaited<ReturnType<typeof save>>
      try {
        result = await save(false)
      } catch (err) {
        // Storage cleanup removed (or is removing) a model this save skipped uploading: upload it
        // again and retry once (ADR-039).
        if (!(err instanceof AssetMissingError)) throw err
        result = await save(true)
      }
      if (
        result.status === 'conflict' &&
        (await isOwnVersion(client, result.currentVersionId, entry.unconfirmed ?? []))
      ) {
        entry = await updateEntry(platform, document.id, {
          projectId: result.projectId,
          baseVersionId: result.currentVersionId,
        })
        result = await save(false)
      }
      pending = null
      clearRetry()
      if (result.status === 'conflict') {
        return handleConflict(platform, path, document, result.currentVersionId, {
          deviceName: result.deviceName ?? 'another PC',
          changedAt: result.createdAt,
        })
      }
      await updateEntry(platform, document.id, {
        projectId: result.projectId,
        baseVersionId: result.versionId,
        remixedFromSlug: undefined,
        unconfirmed: undefined,
      })
      if (projectStore.project.id === document.id) {
        projectStore.aiEditedSinceSync = false
        projectStore.aiEditedBy = null
        syncState.value = 'synced'
        const saved = savedEditCounts.get(document)
        if (saved !== undefined) {
          syncedEditCount.value = saved
          editCountKey = openProjectKey()
        }
      }
      void afterSynced(platform, result.projectId)
      void requestStorageCleanup(client) // pruned versions may have freed files (throttled)
      return true
    } catch (err) {
      if (isOfflineError(err)) {
        pending = { path, document }
        syncState.value = 'offline'
        scheduleRetry(platform)
      } else {
        syncState.value = 'error'
        syncError.value = cloudErrorMessage(err)
        // Limits are messages, not screens (Accounts and Cloud v1, section E).
        if (isLimitError(err)) useToastsStore().show(syncError.value, 'error', 8000)
      }
      return false
    }
  }

  /** Extension point for step 4.4 (thumbnail upload) and storage usage. */
  const afterSyncedHooks = new Set<(platform: Platform, projectId: string) => Promise<void>>()
  async function afterSynced(platform: Platform, projectId: string) {
    for (const hook of afterSyncedHooks) {
      try {
        await hook(platform, projectId)
      } catch {
        // Thumbnails are best effort.
      }
    }
    void refreshStorageUsed(platform)
  }

  /** "Name (copy)", or "(copy 2)" and so on: an earlier copy is never overwritten. */
  async function freeCopyPath(platform: Platform, folder: string | null, title: string) {
    for (let n = 1; n < 100; n++) {
      const name = n === 1 ? `${title} (copy)` : `${title} (copy ${n})`
      const path = buildDefaultSavePath(folder, sanitizeFileName(name))
      try {
        await platform.readTextFile(path)
      } catch {
        return { name, path }
      }
    }
    const name = `${title} (copy ${Date.now()})`
    return { name, path: buildDefaultSavePath(folder, sanitizeFileName(name)) }
  }

  async function handleConflict(
    platform: Platform,
    path: string,
    mine: ProjectDocument,
    cloudVersionId: string,
    info: { deviceName: string; changedAt: string },
  ): Promise<boolean> {
    const client = getSupabase(platform)!
    syncState.value = 'error'
    syncError.value = `Changed on ${info.deviceName}. Choose which version to keep.`
    const choice = await askConflict({ projectName: mine.name, ...info })
    if (choice === 'cancel') {
      conflictUnanswered.value = true
      return false
    }
    if (choice === 'keep-mine') {
      await updateEntry(platform, mine.id, { baseVersionId: cloudVersionId })
      return pushNow(platform, path, mine, true)
    }
    try {
      const cloudDoc = parseCloudDocument(
        await fromCloudDocument(client, await fetchVersionDocument(client, cloudVersionId)),
      )
      await updateEntry(platform, mine.id, {
        baseVersionId: cloudVersionId,
        unconfirmed: undefined,
      })
      replacedCounts.set(mine.id, (replacedCounts.get(mine.id) ?? 0) + 1)
      if (choice === 'use-cloud') {
        await filesStore.writeAndOpen(platform, path, cloudDoc, { skipUnsavedPrompt: true })
        syncState.value = 'synced'
        syncedEditCount.value = projectStore.editCount // the open file is now the cloud version
        editCountKey = openProjectKey()
        syncError.value = null
        useToastsStore().show('Opened the cloud version.')
        return true
      }
      // keep-both: the cloud version goes to the original file; yours becomes a copy next to it.
      await writeProjectFile(platform, path, cloudDoc, cloudDoc.updatedAt)
      const { name, path: copyPath } = await freeCopyPath(
        platform,
        extractFolderPath(path) || null,
        mine.name,
      )
      const copy = asLocalCopy(mine, name)
      await updateEntry(platform, copy.id, { keepInCloud: true })
      await filesStore.writeAndOpen(platform, copyPath, copy, { skipUnsavedPrompt: true })
      useToastsStore().show(`Your version was saved as "${copy.name}".`)
      return pushNow(platform, copyPath, copy)
    } catch (err) {
      syncState.value = 'error'
      syncError.value = cloudErrorMessage(err)
      return false
    }
  }

  async function syncNow(platform: Platform) {
    const path = filesStore.currentFilePath
    if (!path) return
    if (projectStore.isDirty) {
      await filesStore.saveProject(platform)
      return
    }
    const read = await readProjectFile(platform, path)
    if (read.ok) await pushVersion(platform, path, read.project)
  }

  async function setKeepInCloud(platform: Platform, keep: boolean) {
    const id = projectStore.project.id
    await updateEntry(platform, id, { keepInCloud: keep })
    if (keep) await syncNow(platform)
    else syncState.value = 'local-only'
  }

  async function keepInCloudForOpenProject(platform: Platform): Promise<boolean | undefined> {
    return (await entryFor(platform, projectStore.project.id)).keepInCloud
  }

  // ---- Open from cloud -------------------------------------------------------------------

  async function refreshProjects(platform: Platform) {
    const client = getSupabase(platform)
    const userId = auth.user?.id
    if (!client || !userId) return
    projectsLoading.value = true
    projectsError.value = null
    try {
      projects.value = await listCloudProjects(client, userId)
    } catch (err) {
      projectsError.value = cloudErrorMessage(err)
    } finally {
      projectsLoading.value = false
    }
  }

  function openFromCloudDialog(platform: Platform) {
    if (!auth.isSignedIn) {
      auth.openSignIn(() => openFromCloudDialog(platform))
      return
    }
    openDialogOpen.value = true
    void refreshProjects(platform)
  }

  async function downloadDocument(platform: Platform, versionId: string) {
    const client = getSupabase(platform)!
    return parseCloudDocument(
      await fromCloudDocument(client, await fetchVersionDocument(client, versionId)),
    )
  }

  async function uniqueLocalPath(platform: Platform, title: string, localId: string) {
    const dir = await platform.getDefaultProjectsDir()
    for (let n = 1; n < 100; n++) {
      const name = n === 1 ? title : `${title} (${n})`
      const path = buildDefaultSavePath(dir, name)
      try {
        const text = await platform.readTextFile(path)
        // Same project already downloaded here: reuse that file.
        if (text.includes(`"id": "${localId}"`)) return path
      } catch {
        return path
      }
    }
    return buildDefaultSavePath(dir, `${title} ${Date.now()}`)
  }

  async function openCloudProject(platform: Platform, row: CloudProjectRow): Promise<boolean> {
    if (!row.currentVersionId) return false
    if (!(await filesStore.confirmDiscardIfDirty(platform))) return false
    busyProjectId.value = row.id
    try {
      const doc = await downloadDocument(platform, row.currentVersionId)
      const path = await uniqueLocalPath(platform, row.title, doc.id)
      await updateEntry(platform, doc.id, {
        keepInCloud: true,
        projectId: row.id,
        baseVersionId: row.currentVersionId,
      })
      const ok = await filesStore.writeAndOpen(platform, path, doc, { skipUnsavedPrompt: true })
      if (ok) {
        openDialogOpen.value = false
        syncState.value = 'synced'
      }
      return ok
    } catch (err) {
      projectsError.value = cloudErrorMessage(err)
      return false
    } finally {
      busyProjectId.value = null
    }
  }

  async function renameProject(platform: Platform, row: CloudProjectRow, title: string) {
    const client = getSupabase(platform)
    if (!client || !title.trim()) return
    try {
      await renameCloudProject(client, row.id, title)
      await refreshProjects(platform)
    } catch (err) {
      projectsError.value = cloudErrorMessage(err)
    }
  }

  async function downloadCopy(platform: Platform, row: CloudProjectRow) {
    if (!row.currentVersionId) return
    try {
      const doc = asLocalCopy(await downloadDocument(platform, row.currentVersionId), row.title)
      const path = await pickSaveProjectPath(platform, row.title, null)
      if (!path) return
      await writeProjectFile(platform, path, doc)
      useToastsStore().show(`Saved a copy to ${path}`, 'success')
    } catch (err) {
      projectsError.value = cloudErrorMessage(err)
    }
  }

  async function deleteProject(platform: Platform, row: CloudProjectRow) {
    const client = getSupabase(platform)
    if (!client) return
    try {
      await deleteCloudProject(client, row.id)
      // Its files are queued for removal and no longer count; remove them now (ADR-039).
      void requestStorageCleanup(client, { force: true })
      const map = await getMap(platform)
      for (const [key, entry] of Object.entries(map)) {
        if (entry.projectId === row.id) {
          map[key] = { keepInCloud: false }
        }
      }
      await saveSyncMap(platform, map)
      if (projectStore.project.id === row.localId) syncState.value = 'local-only'
      await refreshProjects(platform)
      void refreshStorageUsed(platform)
      useToastsStore().show(`Deleted "${row.title}" from your cloud. Local files are untouched.`)
    } catch (err) {
      projectsError.value = cloudErrorMessage(err)
    }
  }

  // ---- Version history -------------------------------------------------------------------

  async function openHistory(platform: Platform, row: CloudProjectRow) {
    const client = getSupabase(platform)
    if (!client) return
    historyProject.value = row
    versions.value = []
    versionsError.value = null
    versionsLoading.value = true
    try {
      versions.value = await listVersions(client, row.id)
    } catch (err) {
      versionsError.value = cloudErrorMessage(err)
    } finally {
      versionsLoading.value = false
    }
  }

  async function openHistoryForOpenProject(platform: Platform) {
    const entry = await entryFor(platform, projectStore.project.id)
    if (!entry.projectId) return
    await refreshProjects(platform)
    const row = projects.value.find((p) => p.id === entry.projectId)
    if (row) await openHistory(platform, row)
  }

  function closeHistory() {
    historyProject.value = null
  }

  /** "Open this version" opens it as an unsaved copy (it never overwrites your file). */
  async function openVersionAsCopy(platform: Platform, version: CloudVersionRow) {
    const row = historyProject.value
    if (!row) return
    try {
      const doc = await downloadDocument(platform, version.id)
      const stamp = new Date(version.createdAt).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
      const copy = asLocalCopy(doc, `${row.title} (${stamp})`)
      if (await filesStore.openUnsavedDocument(platform, copy)) {
        historyProject.value = null
        openDialogOpen.value = false
        syncState.value = 'none'
      }
    } catch (err) {
      versionsError.value = cloudErrorMessage(err)
    }
  }

  /** Signed in: lets the server remove files nothing uses any more (throttled, ADR-039). */
  function cleanUpStorage(platform: Platform) {
    const client = getSupabase(platform)
    if (client && auth.isSignedIn) void requestStorageCleanup(client)
  }

  async function refreshStorageUsed(platform: Platform) {
    const client = getSupabase(platform)
    if (!client || !auth.isSignedIn) {
      storageUsedBytes.value = null
      return
    }
    storageUsedBytes.value = await fetchStorageUsed(client)
  }

  /** Marks a newly opened shared project's remix origin (step 4.5). */
  async function rememberRemix(platform: Platform, localId: string, slug: string) {
    await updateEntry(platform, localId, { remixedFromSlug: slug })
  }

  return {
    syncState,
    syncError,
    unsyncedChanges,
    keepPrompt,
    conflictPrompt,
    conflictUnanswered,
    projectSettingsOpen,
    openDialogOpen,
    projects,
    projectsLoading,
    projectsError,
    busyProjectId,
    historyProject,
    versions,
    versionsLoading,
    versionsError,
    storageUsedBytes,
    storageText,
    afterSyncedHooks,
    init,
    refreshStateForOpenProject,
    resolveKeepPrompt,
    resolveConflict,
    pushVersion,
    syncNow,
    setKeepInCloud,
    keepInCloudForOpenProject,
    refreshProjects,
    openFromCloudDialog,
    openCloudProject,
    renameProject,
    downloadCopy,
    deleteProject,
    openHistory,
    openHistoryForOpenProject,
    closeHistory,
    openVersionAsCopy,
    refreshStorageUsed,
    cleanUpStorage,
    rememberRemix,
    entryFor,
    updateEntry,
    whenIdle,
  }
})
