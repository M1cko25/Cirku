import {
  PROJECT_FILE_EXTENSION,
  PROJECT_SCHEMA_VERSION,
  parseProject,
  serializeProject,
  type ProjectDocument,
} from '@cirku/project-format'
import type { FileDialogFilter, Platform, PlatformOs } from '@cirku/ui'
import type { OpenFileError, RecentFileEntry, RecoverySnapshot } from '@/types/projectFile'

export const RECENT_FILES_APP_DATA_PATH = 'recent-files.json'
export const RECOVERY_APP_DATA_PATH = 'recovery/autosave.json'
export const MAX_RECENT_FILES = 10
export const AUTOSAVE_INTERVAL_MS = 30_000

export const CIRKU_FILE_FILTERS: FileDialogFilter[] = [
  { name: 'Cirku Project', extensions: [PROJECT_FILE_EXTENSION] },
]

export type ReadProjectResult =
  { ok: true; project: ProjectDocument } | { ok: false; error: OpenFileError }

interface StoredRecentFile {
  path: string
  name: string
  folder: string
  openedAt: string
}

interface StoredRecoverySnapshot {
  savedAt: string
  sourcePath: string | null
  project: unknown
}

export function extractFileName(filePath: string): string {
  const trimmed = filePath.replace(/[\\/]+$/, '')
  const sepIdx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return sepIdx >= 0 ? trimmed.slice(sepIdx + 1) : trimmed
}

export function extractFolderPath(filePath: string): string {
  const trimmed = filePath.replace(/[\\/]+$/, '')
  const sepIdx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (sepIdx < 0) return ''
  if (sepIdx === 0) return trimmed.slice(0, 1)
  // Keep Windows drive root like `C:\` intact.
  if (sepIdx === 2 && trimmed[1] === ':') return trimmed.slice(0, 3)
  return trimmed.slice(0, sepIdx)
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*]/g, '')
    .split('')
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
  return cleaned || 'Untitled'
}

export function ensureCirkuExtension(filePath: string): string {
  if (filePath.toLowerCase().endsWith(`.${PROJECT_FILE_EXTENSION}`)) {
    return filePath
  }
  return `${filePath}.${PROJECT_FILE_EXTENSION}`
}

export function buildDefaultSavePath(projectsDir: string | null, projectName: string): string {
  const fileName = `${sanitizeFileName(projectName)}.${PROJECT_FILE_EXTENSION}`
  if (!projectsDir) return fileName
  const sep = projectsDir.includes('\\') ? '\\' : '/'
  const cleanDir = projectsDir.replace(/[\\/]+$/, '')
  return `${cleanDir}${sep}${fileName}`
}

export function formatWindowTitle(projectName: string, isDirty: boolean): string {
  const name = projectName.trim() || 'Untitled'
  return isDirty ? `• ${name} — Cirku` : `${name} — Cirku`
}

export function formatRecoveryTimestamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (sameDay) return time

  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return `${day}, ${time}`
}

export function normalizePathKey(filePath: string, os: PlatformOs): string {
  const trimmed = filePath.trim()
  return os === 'windows' ? trimmed.replace(/\//g, '\\').toLowerCase() : trimmed
}

function isNewerSchemaVersionText(text: string): boolean {
  try {
    const raw: unknown = JSON.parse(text)
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      const version = (raw as { schemaVersion?: unknown }).schemaVersion
      return (
        typeof version === 'number' && Number.isInteger(version) && version > PROJECT_SCHEMA_VERSION
      )
    }
  } catch {
    // Invalid JSON is handled as damaged.
  }
  return false
}

export function parseProjectFileText(text: string): ReadProjectResult {
  const parsed = parseProject(text)
  if (parsed.ok) {
    return { ok: true, project: parsed.project }
  }

  if (isNewerSchemaVersionText(text) || parsed.error.toLowerCase().includes('newer cirku')) {
    return {
      ok: false,
      error: {
        kind: 'newer-version',
        title: 'Newer Cirku required',
        message: 'This project was made with a newer version of Cirku.',
        detail: parsed.error,
      },
    }
  }

  return {
    ok: false,
    error: {
      kind: 'damaged',
      title: "Couldn't open project",
      message: "This file is damaged and can't be opened.",
      detail: parsed.issues[0] ?? parsed.error,
    },
  }
}

export function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return 'Unexpected error'
}

export async function pickOpenProjectPath(
  platform: Platform,
  currentFilePath: string | null,
): Promise<string | null> {
  const defaultPath = currentFilePath
    ? extractFolderPath(currentFilePath)
    : ((await platform.getDefaultProjectsDir()) ?? undefined)

  return platform.openFileDialog({
    title: 'Open Cirku project',
    defaultPath,
    filters: CIRKU_FILE_FILTERS,
  })
}

export async function pickSaveProjectPath(
  platform: Platform,
  projectName: string,
  currentFilePath: string | null,
): Promise<string | null> {
  const defaultPath = currentFilePath
    ? currentFilePath
    : buildDefaultSavePath(await platform.getDefaultProjectsDir(), projectName)

  const selected = await platform.saveFileDialog({
    title: 'Save Cirku project',
    defaultPath,
    filters: CIRKU_FILE_FILTERS,
  })
  return selected ? ensureCirkuExtension(selected) : null
}

export async function readProjectFile(
  platform: Platform,
  path: string,
): Promise<ReadProjectResult> {
  let text: string
  try {
    text = await platform.readTextFile(path)
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: 'read-failed',
        title: "Couldn't open project",
        message: "This file couldn't be read.",
        detail: toErrorMessage(err),
      },
    }
  }
  return parseProjectFileText(text)
}

export async function writeProjectFile(
  platform: Platform,
  path: string,
  project: ProjectDocument,
  now: string = new Date().toISOString(),
): Promise<void> {
  const serialized = serializeProject({
    ...project,
    updatedAt: now,
  })
  await platform.writeTextFile(path, serialized)
}

function parseStoredRecentList(raw: string | null, os: PlatformOs): RecentFileEntry[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const seen = new Set<string>()
    const entries: RecentFileEntry[] = []
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue
      const candidate = item as Partial<StoredRecentFile>
      if (typeof candidate.path !== 'string' || !candidate.path.trim()) continue
      const key = normalizePathKey(candidate.path, os)
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({
        path: candidate.path,
        name:
          typeof candidate.name === 'string' && candidate.name
            ? candidate.name
            : extractFileName(candidate.path),
        folder:
          typeof candidate.folder === 'string'
            ? candidate.folder
            : extractFolderPath(candidate.path),
        openedAt:
          typeof candidate.openedAt === 'string' ? candidate.openedAt : new Date(0).toISOString(),
      })
      if (entries.length >= MAX_RECENT_FILES) break
    }
    return entries
  } catch {
    return []
  }
}

async function persistRecentList(platform: Platform, entries: RecentFileEntry[]): Promise<void> {
  const stored: StoredRecentFile[] = entries.slice(0, MAX_RECENT_FILES).map((entry) => ({
    path: entry.path,
    name: entry.name,
    folder: entry.folder,
    openedAt: entry.openedAt,
  }))
  await platform.writeAppDataTextFile(RECENT_FILES_APP_DATA_PATH, JSON.stringify(stored, null, 2))
}

export async function loadRecentFiles(platform: Platform): Promise<RecentFileEntry[]> {
  let raw: string | null = null
  try {
    raw = await platform.readAppDataTextFile(RECENT_FILES_APP_DATA_PATH)
  } catch {
    return []
  }
  const entries = parseStoredRecentList(raw, platform.os)
  if (entries.length === 0) return []

  try {
    const checks = await platform.checkRecentFiles()
    const statusByKey = new Map<string, boolean>()
    for (const check of checks) {
      statusByKey.set(normalizePathKey(check.path, platform.os), check.exists)
    }
    return entries.map((entry) => {
      const exists = statusByKey.get(normalizePathKey(entry.path, platform.os))
      return {
        ...entry,
        missing: exists === undefined ? false : !exists,
      }
    })
  } catch {
    return entries
  }
}

export async function recordRecentFile(
  platform: Platform,
  path: string,
  now: string = new Date().toISOString(),
): Promise<RecentFileEntry[]> {
  let existingRaw: string | null = null
  try {
    existingRaw = await platform.readAppDataTextFile(RECENT_FILES_APP_DATA_PATH)
  } catch {
    existingRaw = null
  }
  const existing = parseStoredRecentList(existingRaw, platform.os)
  const nextKey = normalizePathKey(path, platform.os)
  const nextEntry: RecentFileEntry = {
    path,
    name: extractFileName(path),
    folder: extractFolderPath(path),
    openedAt: now,
    missing: false,
  }
  const merged = [
    nextEntry,
    ...existing.filter((entry) => normalizePathKey(entry.path, platform.os) !== nextKey),
  ].slice(0, MAX_RECENT_FILES)

  await persistRecentList(platform, merged)
  return merged
}

export async function removeRecentFile(
  platform: Platform,
  path: string,
): Promise<RecentFileEntry[]> {
  let existingRaw: string | null = null
  try {
    existingRaw = await platform.readAppDataTextFile(RECENT_FILES_APP_DATA_PATH)
  } catch {
    existingRaw = null
  }
  const existing = parseStoredRecentList(existingRaw, platform.os)
  const targetKey = normalizePathKey(path, platform.os)
  const next = existing.filter((entry) => normalizePathKey(entry.path, platform.os) !== targetKey)
  await persistRecentList(platform, next)
  return loadRecentFiles(platform)
}

export async function clearRecentFiles(platform: Platform): Promise<RecentFileEntry[]> {
  await persistRecentList(platform, [])
  return []
}

export async function saveRecoveryBackup(
  platform: Platform,
  project: ProjectDocument,
  sourcePath: string | null,
  now: string = new Date().toISOString(),
): Promise<void> {
  const snapshot: StoredRecoverySnapshot = {
    savedAt: now,
    sourcePath,
    project,
  }
  await platform.writeAppDataTextFile(RECOVERY_APP_DATA_PATH, JSON.stringify(snapshot, null, 2))
}

export async function loadRecoveryBackup(platform: Platform): Promise<RecoverySnapshot | null> {
  let raw: string | null
  try {
    raw = await platform.readAppDataTextFile(RECOVERY_APP_DATA_PATH)
  } catch {
    return null
  }
  if (!raw) return null

  try {
    const parsed = JSON.parse(raw) as Partial<StoredRecoverySnapshot>
    if (typeof parsed !== 'object' || parsed === null || typeof parsed.savedAt !== 'string') {
      return null
    }
    const projectResult = parseProject(JSON.stringify(parsed.project))
    if (!projectResult.ok) return null

    return {
      savedAt: parsed.savedAt,
      sourcePath: typeof parsed.sourcePath === 'string' ? parsed.sourcePath : null,
      project: projectResult.project,
    }
  } catch {
    return null
  }
}

export async function clearRecoveryBackup(platform: Platform): Promise<void> {
  try {
    await platform.removeAppDataFile(RECOVERY_APP_DATA_PATH)
  } catch {
    // Removing a missing or inaccessible recovery file should never block save/quit.
  }
}
