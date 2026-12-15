import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import { createMockPlatform } from '@cirku/ui'
import {
  buildDefaultSavePath,
  clearRecentFiles,
  clearRecoveryBackup,
  ensureCirkuExtension,
  extractFileName,
  extractFolderPath,
  formatWindowTitle,
  loadRecentFiles,
  loadRecoveryBackup,
  MAX_RECENT_FILES,
  parseProjectFileText,
  readProjectFile,
  recordRecentFile,
  removeRecentFile,
  sanitizeFileName,
  saveRecoveryBackup,
  writeProjectFile,
} from './projectFileService'

const NOW = '2026-12-15T12:00:00.000Z'

describe('projectFileService path & formatting helpers', () => {
  it('extracts file names and folders across Windows and Unix paths', () => {
    expect(extractFileName('C:\\Users\\Mico\\Documents\\Cirku\\Smart Room.cirku')).toBe(
      'Smart Room.cirku',
    )
    expect(extractFolderPath('C:\\Users\\Mico\\Documents\\Cirku\\Smart Room.cirku')).toBe(
      'C:\\Users\\Mico\\Documents\\Cirku',
    )
    expect(extractFileName('/home/mico/Documents/Cirku/demo.cirku')).toBe('demo.cirku')
    expect(extractFolderPath('/home/mico/Documents/Cirku/demo.cirku')).toBe(
      '/home/mico/Documents/Cirku',
    )
  })

  it('sanitizes project names and builds default save paths', () => {
    expect(sanitizeFileName('Smart: Room / v1?')).toBe('Smart Room v1')
    expect(sanitizeFileName('   ...  ')).toBe('Untitled')
    expect(ensureCirkuExtension('C:\\Projects\\blink')).toBe('C:\\Projects\\blink.cirku')
    expect(ensureCirkuExtension('C:\\Projects\\blink.CIRKU')).toBe('C:\\Projects\\blink.CIRKU')
    expect(buildDefaultSavePath('C:\\Users\\Mico\\Documents\\Cirku', 'Smart Room')).toBe(
      'C:\\Users\\Mico\\Documents\\Cirku\\Smart Room.cirku',
    )
    expect(buildDefaultSavePath('/Users/mico/Documents/Cirku', 'Smart Room')).toBe(
      '/Users/mico/Documents/Cirku/Smart Room.cirku',
    )
  })

  it('formats window titles with a dot when dirty', () => {
    expect(formatWindowTitle('Smart Room', false)).toBe('Smart Room — Cirku')
    expect(formatWindowTitle('Smart Room', true)).toBe('• Smart Room — Cirku')
  })
})

describe('projectFileService save/open round-trip and error messages', () => {
  it('writes and reads back a .cirku project cleanly', async () => {
    const platform = createMockPlatform()
    const doc = createEmptyProject({ id: 'proj-1', name: 'Greenhouse', now: NOW })
    doc.parts.push({
      id: 'part-1',
      partId: 'uno',
      name: 'Uno 1',
      transform: { position: [0.02, 0, 0.01], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: {},
    })

    const path = 'C:\\Users\\Mico\\Documents\\Cirku\\Greenhouse.cirku'
    await writeProjectFile(platform, path, doc, '2026-12-15T12:30:00.000Z')

    const opened = await readProjectFile(platform, path)
    expect(opened.ok).toBe(true)
    if (opened.ok) {
      expect(opened.project.id).toBe('proj-1')
      expect(opened.project.name).toBe('Greenhouse')
      expect(opened.project.parts).toHaveLength(1)
      expect(opened.project.parts[0]?.name).toBe('Uno 1')
      expect(opened.project.updatedAt).toBe('2026-12-15T12:30:00.000Z')
    }
  })

  it('returns plain-words messages for damaged and newer-version .cirku files', () => {
    const damagedJson = parseProjectFileText('{not valid json')
    expect(damagedJson.ok).toBe(false)
    if (!damagedJson.ok) {
      expect(damagedJson.error.kind).toBe('damaged')
      expect(damagedJson.error.message).toBe("This file is damaged and can't be opened.")
    }

    const damagedSchema = parseProjectFileText(JSON.stringify({ schemaVersion: 1, id: 'only-id' }))
    expect(damagedSchema.ok).toBe(false)
    if (!damagedSchema.ok) {
      expect(damagedSchema.error.kind).toBe('damaged')
      expect(damagedSchema.error.message).toBe("This file is damaged and can't be opened.")
    }

    const newerVersion = parseProjectFileText(
      JSON.stringify({
        ...createEmptyProject({ id: 'p-new', name: 'Future', now: NOW }),
        schemaVersion: 99,
      }),
    )
    expect(newerVersion.ok).toBe(false)
    if (!newerVersion.ok) {
      expect(newerVersion.error.kind).toBe('newer-version')
      expect(newerVersion.error.message).toBe(
        'This project was made with a newer version of Cirku.',
      )
    }
  })
})

describe('projectFileService recent files list', () => {
  it('caps recent files at 10, deduplicates, and flags missing files', async () => {
    const existingFiles: Record<string, string> = {}
    for (let i = 1; i <= 12; i++) {
      // Leave project-11 missing on disk to verify missing detection.
      if (i !== 11) {
        existingFiles[`C:\\Projects\\project-${i}.cirku`] = '{}'
      }
    }
    const platform = createMockPlatform({ os: 'windows', initialFiles: existingFiles })

    for (let i = 1; i <= 12; i++) {
      await recordRecentFile(platform, `C:\\Projects\\project-${i}.cirku`, NOW)
    }
    // Re-opening an older entry moves it to the top without duplicating.
    await recordRecentFile(platform, 'c:\\projects\\project-5.cirku', NOW)

    const loaded = await loadRecentFiles(platform)
    expect(loaded).toHaveLength(MAX_RECENT_FILES)
    expect(loaded[0]?.name).toBe('project-5.cirku')
    expect(loaded[1]?.name).toBe('project-12.cirku')
    expect(loaded.find((item) => item.name === 'project-11.cirku')?.missing).toBe(true)
    expect(loaded.find((item) => item.name === 'project-12.cirku')?.missing).toBe(false)

    const afterRemove = await removeRecentFile(platform, 'C:\\Projects\\project-11.cirku')
    expect(afterRemove.some((item) => item.name === 'project-11.cirku')).toBe(false)

    const afterClear = await clearRecentFiles(platform)
    expect(afterClear).toEqual([])
  })
})

describe('projectFileService crash recovery backup', () => {
  it('saves, loads, and clears recovery backups and ignores corrupt data', async () => {
    const platform = createMockPlatform()
    expect(await loadRecoveryBackup(platform)).toBeNull()

    const doc = createEmptyProject({ id: 'rec-1', name: 'Crash Test', now: NOW })
    await saveRecoveryBackup(platform, doc, 'C:\\Projects\\crash.cirku', NOW)

    const loaded = await loadRecoveryBackup(platform)
    expect(loaded).not.toBeNull()
    expect(loaded?.savedAt).toBe(NOW)
    expect(loaded?.sourcePath).toBe('C:\\Projects\\crash.cirku')
    expect(loaded?.project.name).toBe('Crash Test')

    await clearRecoveryBackup(platform)
    expect(await loadRecoveryBackup(platform)).toBeNull()

    await platform.writeAppDataTextFile('recovery/autosave.json', '{corrupt')
    expect(await loadRecoveryBackup(platform)).toBeNull()
  })
})
