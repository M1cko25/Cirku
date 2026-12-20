import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createEmptyProject, IDENTITY_TRANSFORM, serializeProject } from '@cirku/project-format'
import { createMockPlatform } from '@cirku/ui'
import {
  loadRecoveryBackup,
  RECOVERY_APP_DATA_PATH,
  recordRecentFile,
} from '@/services/projectFileService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useProjectFilesStore } from '@/stores/projectFiles'

const NOW = '2026-12-15T12:00:00.000Z'

describe('useProjectFilesStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('tracks dirty state, saves with default Documents/Cirku path, and does not rename file on project rename', async () => {
    let seenDefaultPath: string | undefined
    const platform = createMockPlatform({
      saveFileDialog: async (opts) => {
        seenDefaultPath = opts?.defaultPath
        return '/Documents/Cirku/Smart Room.cirku'
      },
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()

    expect(filesStore.saveStatus).toBe('saved')
    expect(filesStore.windowTitle).toBe('Untitled — Cirku')

    projectStore.run('rename_project', { name: 'Smart Room' })
    expect(projectStore.isDirty).toBe(true)
    expect(filesStore.saveStatus).toBe('dirty')
    expect(filesStore.windowTitle).toBe('• Smart Room — Cirku')

    const saved = await filesStore.saveProject(platform)
    expect(saved).toBe(true)
    expect(seenDefaultPath).toBe('/Documents/Cirku/Smart Room.cirku')
    expect(filesStore.currentFilePath).toBe('/Documents/Cirku/Smart Room.cirku')
    expect(filesStore.displayTitle).toBe('Smart Room.cirku')
    expect(filesStore.saveStatus).toBe('saved')
    expect(filesStore.windowTitle).toBe('Smart Room — Cirku')

    // Renaming the project in the top bar does NOT rename the file on disk.
    projectStore.run('rename_project', { name: 'Smart Room v2' })
    expect(filesStore.currentFilePath).toBe('/Documents/Cirku/Smart Room.cirku')
    expect(filesStore.currentFileName).toBe('Smart Room.cirku')
    expect(filesStore.windowTitle).toBe('• Smart Room v2 — Cirku')

    // Undoing back to the saved revision clears dirty state cleanly.
    projectStore.undo()
    expect(projectStore.isDirty).toBe(false)
    expect(filesStore.saveStatus).toBe('saved')
  })

  it('opens a valid project via load() clearing undo history, and leaves current project untouched on damaged/newer files', async () => {
    const validDoc = createEmptyProject({ id: 'opened-1', name: 'Opened Lab', now: NOW })
    const newerDoc = { ...validDoc, schemaVersion: 42 }
    const platform = createMockPlatform({
      initialFiles: {
        '/Documents/Cirku/valid.cirku': serializeProject(validDoc),
        '/Documents/Cirku/damaged.cirku': '{broken',
        '/Documents/Cirku/newer.cirku': JSON.stringify(newerDoc),
      },
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()

    projectStore.run('rename_project', { name: 'Current Work' })
    expect(projectStore.canUndo).toBe(true)

    // Damaged file: shows plain-words error and keeps current project intact.
    const damagedOk = await filesStore.openProjectPath(platform, '/Documents/Cirku/damaged.cirku', {
      skipUnsavedPrompt: true,
    })
    expect(damagedOk).toBe(false)
    expect(filesStore.openError?.message).toBe("This file is damaged and can't be opened.")
    expect(projectStore.project.name).toBe('Current Work')
    filesStore.dismissOpenError()

    // Newer version file: shows plain-words error and keeps current project intact.
    const newerOk = await filesStore.openProjectPath(platform, '/Documents/Cirku/newer.cirku', {
      skipUnsavedPrompt: true,
    })
    expect(newerOk).toBe(false)
    expect(filesStore.openError?.message).toBe(
      'This project was made with a newer version of Cirku.',
    )
    expect(projectStore.project.name).toBe('Current Work')
    filesStore.dismissOpenError()

    // Valid file: opens cleanly and clears undo history.
    const openedOk = await filesStore.openProjectPath(platform, '/Documents/Cirku/valid.cirku', {
      skipUnsavedPrompt: true,
    })
    expect(openedOk).toBe(true)
    expect(projectStore.project.name).toBe('Opened Lab')
    expect(projectStore.canUndo).toBe(false)
    expect(projectStore.isDirty).toBe(false)
    expect(filesStore.currentFilePath).toBe('/Documents/Cirku/valid.cirku')
  })

  it('prompts for unsaved changes on New and window close, and clears recovery on clean close', async () => {
    const closeWindow = vi.fn(async () => {})
    const platform = createMockPlatform({
      saveFileDialog: async () => '/Documents/Cirku/Saved.cirku',
      closeWindow,
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()

    projectStore.run('rename_project', { name: 'Draft' })
    await filesStore.writeAutosaveIfDirty(platform)
    expect(await loadRecoveryBackup(platform)).not.toBeNull()

    // Cancel keeps the project.
    const newCancel = filesStore.newProject(platform)
    expect(filesStore.unsavedPrompt?.projectName).toBe('Draft')
    filesStore.resolveUnsavedPrompt('cancel')
    expect(await newCancel).toBe(false)
    expect(projectStore.project.name).toBe('Draft')

    // Don't save resets to a fresh Untitled project.
    const newDiscard = filesStore.newProject(platform)
    filesStore.resolveUnsavedPrompt('dont-save')
    expect(await newDiscard).toBe(true)
    expect(projectStore.project.name).toBe('Untitled')
    expect(filesStore.currentFilePath).toBeNull()

    // Dirty close -> Save -> writes file, clears recovery, closes window.
    projectStore.run('rename_project', { name: 'Saved' })
    await filesStore.writeAutosaveIfDirty(platform)
    expect(await loadRecoveryBackup(platform)).not.toBeNull()

    const quitPromise = filesStore.quitApp(platform)
    expect(filesStore.unsavedPrompt?.projectName).toBe('Saved')
    filesStore.resolveUnsavedPrompt('save')
    expect(await quitPromise).toBe(true)
    expect(closeWindow).toHaveBeenCalledOnce()
    expect(await loadRecoveryBackup(platform)).toBeNull()
  })

  it('hides the New project dialog while asking to save, so the prompt is not covered', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()
    projectStore.run('rename_project', { name: 'Draft' })

    // Cancel: the save prompt shows alone, then New project comes back.
    filesStore.openNewProjectDialog()
    const cancelled = filesStore.newProjectFromTemplate(platform, 'plant-monitor')
    expect(filesStore.unsavedPrompt?.projectName).toBe('Draft')
    expect(filesStore.newProjectOpen).toBe(false)
    filesStore.resolveUnsavedPrompt('cancel')
    expect(await cancelled).toBe(false)
    expect(filesStore.newProjectOpen).toBe(true)
    expect(projectStore.project.name).toBe('Draft')

    // Don't save: the template opens and the dialog stays closed.
    const opened = filesStore.newProjectFromTemplate(platform, 'plant-monitor')
    expect(filesStore.newProjectOpen).toBe(false)
    filesStore.resolveUnsavedPrompt('dont-save')
    expect(await opened).toBe(true)
    expect(filesStore.newProjectOpen).toBe(false)
    expect(projectStore.project.name).not.toBe('Draft')
  })

  it('offers to remove missing recent files when clicked', async () => {
    const platform = createMockPlatform()
    const filesStore = useProjectFilesStore()

    await recordRecentFile(platform, '/Documents/Cirku/gone.cirku', NOW)
    const list = await filesStore.refreshRecentFiles(platform)
    expect(list).toHaveLength(1)
    expect(list[0]?.missing).toBe(true)

    const opened = await filesStore.openRecentEntry(platform, list[0]!)
    expect(opened).toBe(false)
    expect(filesStore.missingRecentPrompt?.entry.path).toBe('/Documents/Cirku/gone.cirku')

    await filesStore.confirmRemoveMissingRecent(platform)
    expect(filesStore.missingRecentPrompt).toBeNull()
    expect(filesStore.recentFiles).toHaveLength(0)
  })

  it('writes recovery backups without changing dirty status and supports restore or discard on startup', async () => {
    const platform = createMockPlatform({
      saveFileDialog: async () => '/Documents/Cirku/original.cirku',
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()

    await filesStore.saveProject(platform)
    const originalFileText = await platform.readTextFile('/Documents/Cirku/original.cirku')

    projectStore.run('rename_project', { name: 'Recovered Scene' })
    const wroteBackup = await filesStore.writeAutosaveIfDirty(platform)
    expect(wroteBackup).toBe(true)
    // Status stays dirty and user's own .cirku file was NOT overwritten.
    expect(projectStore.isDirty).toBe(true)
    expect(await platform.readTextFile('/Documents/Cirku/original.cirku')).toBe(originalFileText)

    // Subsequent autosave with no new edits is a no-op.
    expect(await filesStore.writeAutosaveIfDirty(platform)).toBe(false)

    // Simulate a fresh startup after a crash (new Pinia stores reading same platform appData).
    setActivePinia(createPinia())
    const freshProjectStore = useProjectStore()
    const freshFilesStore = useProjectFilesStore()

    const found = await freshFilesStore.checkStartupRecovery(platform)
    expect(found).not.toBeNull()
    expect(found?.project.name).toBe('Recovered Scene')

    await freshFilesStore.restoreRecovery(platform)
    expect(freshProjectStore.project.name).toBe('Recovered Scene')
    expect(freshProjectStore.isDirty).toBe(true)
    expect(freshFilesStore.currentFilePath).toBeNull()

    // Discard removes the backup from app data.
    await freshFilesStore.checkStartupRecovery(platform)
    await freshFilesStore.discardRecovery(platform)
    expect(await platform.readAppDataTextFile(RECOVERY_APP_DATA_PATH)).toBeNull()
  })

  it('surfaces save errors and clears them on retry', async () => {
    let shouldFail = true
    const platform = createMockPlatform({
      saveFileDialog: async () => '/Documents/Cirku/retry.cirku',
      writeTextFile: async () => {
        if (shouldFail) throw new Error('Disk full')
      },
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()

    projectStore.run('rename_project', { name: 'Retry Test' })
    expect(await filesStore.saveProject(platform)).toBe(false)
    expect(filesStore.saveStatus).toBe('error')
    expect(filesStore.saveError).toBe('Disk full')

    shouldFail = false
    expect(await filesStore.saveProject(platform)).toBe(true)
    expect(filesStore.saveStatus).toBe('saved')
    expect(filesStore.saveError).toBeNull()
  })

  it('opens an older project with doubled breadboard holes cleanly and surfaces Problems warnings', async () => {
    const legacy = createEmptyProject({ id: 'legacy-doubled', name: 'Legacy Wired', now: NOW })
    legacy.parts.push(
      {
        id: 'uno-1',
        partId: 'uno',
        name: 'Uno 1',
        transform: { ...IDENTITY_TRANSFORM, position: [-0.1, 0, 0] },
        properties: {},
        pinLabels: {},
      },
      {
        id: 'bb-1',
        partId: 'breadboard_400',
        name: 'Breadboard 1',
        transform: { ...IDENTITY_TRANSFORM, position: [0, 0, 0] },
        properties: {},
        pinLabels: {},
      },
    )
    legacy.wires.push(
      {
        id: 'w1',
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
        color: '#eab308',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'D12' },
        to: { partInstanceId: 'bb-1', pinId: 'a5' },
        color: '#2563eb',
        bends: [],
      },
    )

    const platform = createMockPlatform({
      initialFiles: {
        '/Documents/Cirku/legacy.cirku': serializeProject(legacy),
      },
    })
    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()
    const editorStore = useEditorStore()

    const opened = await filesStore.openProjectPath(platform, '/Documents/Cirku/legacy.cirku', {
      skipUnsavedPrompt: true,
    })
    expect(opened).toBe(true)
    // Both legacy wires remain intact (never silently dropped)
    expect(projectStore.project.wires).toHaveLength(2)
    // Problems tab surfaces a warning for the doubled hole
    const wiringWarnings = editorStore.problems.filter((p) => p.source === 'wiring')
    expect(wiringWarnings).toHaveLength(1)
    expect(wiringWarnings[0]!.severity).toBe('warning')
    expect(wiringWarnings[0]!.message).toContain('a5')
  })
})
