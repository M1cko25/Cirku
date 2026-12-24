import type { Platform } from '@cirku/ui'
import type { CirkuSupabase, Json } from '@cirku/supabase-client'
import { parseProject, type ProjectDocument } from '@cirku/project-format'
import { CloudLimitError } from '@/services/cloud/cloudLimits'

/** Local bookkeeping per signed-in user and local project id (app data, not the .cirku file). */
export interface CloudSyncEntry {
  /** Answer to "Also keep this project in your cloud?"; undefined = not asked yet. */
  keepInCloud?: boolean
  projectId?: string
  /** The cloud version this PC last synced or opened (conflict detection). */
  baseVersionId?: string
  /** Share slug this project was remixed from (sent once with the first sync). */
  remixedFromSlug?: string
  /** Hashes of versions sent to the cloud whose answer has not arrived (ADR-112). */
  unconfirmed?: string[]
  /** Shared with its compiled code: keep that up to date after each sync (ADR-113). */
  sharesFirmware?: boolean
}

export type CloudSyncMap = Record<string, CloudSyncEntry>

export const CLOUD_SYNC_APP_DATA_PATH = 'cloud-sync.json'

export function syncKey(userId: string, localId: string): string {
  return `${userId}:${localId}`
}

export async function loadSyncMap(platform: Platform): Promise<CloudSyncMap> {
  try {
    const raw = await platform.readAppDataTextFile(CLOUD_SYNC_APP_DATA_PATH)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as CloudSyncMap)
      : {}
  } catch {
    return {}
  }
}

export async function saveSyncMap(platform: Platform, map: CloudSyncMap): Promise<void> {
  await platform.writeAppDataTextFile(CLOUD_SYNC_APP_DATA_PATH, JSON.stringify(map, null, 2))
}

export interface CloudProjectRow {
  id: string
  localId: string
  title: string
  updatedAt: string
  sizeBytes: number
  thumbnailPath: string | null
  currentVersionId: string | null
}

export interface CloudVersionRow {
  id: string
  createdAt: string
  deviceName: string | null
  sizeBytes: number
}

export type SaveVersionResult =
  | { status: 'ok'; projectId: string; versionId: string; createdAt: string }
  | {
      status: 'conflict'
      projectId: string
      currentVersionId: string
      deviceName: string | null
      createdAt: string
    }

/** Maps a database limit error (`limit:<name>:<message>`) to its message. */
export function limitMessage(message: string): string | null {
  const match = /limit:[a-z_]+:(.+)$/s.exec(message)
  return match ? match[1]!.trim() : null
}

/** A model the document refers to is gone or being removed by storage cleanup: upload it again. */
export class AssetMissingError extends Error {
  constructor(path: string) {
    super(`A model file is missing in the cloud (${path}).`)
    this.name = 'AssetMissingError'
  }
}

function throwIf(error: { message: string } | null): void {
  if (!error) return
  const missing = /asset_missing:(\S+)/.exec(error.message)
  if (missing) throw new AssetMissingError(missing[1]!)
  const limit = limitMessage(error.message)
  if (limit) throw new CloudLimitError(limit)
  throw new Error(error.message)
}

export async function saveProjectVersion(
  client: CirkuSupabase,
  input: {
    localId: string
    title: string
    document: unknown
    deviceName: string
    baseVersionId: string | null
    force?: boolean
    remixedFromSlug?: string
  },
): Promise<SaveVersionResult> {
  const { data, error } = await client.rpc('save_project_version', {
    p_local_id: input.localId,
    p_title: input.title,
    p_document: input.document as Json,
    p_device_name: input.deviceName,
    p_base_version_id: input.baseVersionId ?? undefined,
    p_force: input.force ?? false,
    p_remixed_from_slug: input.remixedFromSlug,
  })
  throwIf(error)
  const row = data as Record<string, string | null>
  if (row.status === 'conflict') {
    return {
      status: 'conflict',
      projectId: row.project_id!,
      currentVersionId: row.current_version_id!,
      deviceName: row.device_name ?? null,
      createdAt: row.created_at!,
    }
  }
  return {
    status: 'ok',
    projectId: row.project_id!,
    versionId: row.version_id!,
    createdAt: row.created_at!,
  }
}

/** Only the owner's projects: RLS also lets everyone read public projects. */
export async function listCloudProjects(
  client: CirkuSupabase,
  ownerId: string,
): Promise<CloudProjectRow[]> {
  const { data, error } = await client
    .from('projects')
    .select('id, local_id, title, updated_at, size_bytes, thumbnail_path, current_version_id')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
  throwIf(error)
  return (data ?? []).map((r) => ({
    id: r.id,
    localId: r.local_id,
    title: r.title,
    updatedAt: r.updated_at,
    sizeBytes: r.size_bytes,
    thumbnailPath: r.thumbnail_path,
    currentVersionId: r.current_version_id,
  }))
}

export async function listVersions(
  client: CirkuSupabase,
  projectId: string,
): Promise<CloudVersionRow[]> {
  const { data, error } = await client
    .from('project_versions')
    .select('id, created_at, device_name, size_bytes')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
  throwIf(error)
  return (data ?? []).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    deviceName: r.device_name,
    sizeBytes: r.size_bytes,
  }))
}

export async function fetchVersionDocument(
  client: CirkuSupabase,
  versionId: string,
): Promise<unknown> {
  const { data, error } = await client
    .from('project_versions')
    .select('document')
    .eq('id', versionId)
    .single()
  throwIf(error)
  return data!.document
}

export async function renameCloudProject(
  client: CirkuSupabase,
  projectId: string,
  title: string,
): Promise<void> {
  const { error } = await client
    .from('projects')
    .update({ title: title.trim().slice(0, 200) })
    .eq('id', projectId)
  throwIf(error)
}

export async function deleteCloudProject(client: CirkuSupabase, projectId: string): Promise<void> {
  const { error } = await client.from('projects').delete().eq('id', projectId)
  throwIf(error)
}

export async function fetchStorageUsed(client: CirkuSupabase): Promise<number | null> {
  const { data, error } = await client.rpc('storage_used')
  if (error) return null
  return Number(data)
}

/** A cloud document as a local project with a fresh id (a copy that syncs on its own). */
export function asLocalCopy(doc: ProjectDocument, name: string): ProjectDocument {
  const now = new Date().toISOString()
  return {
    ...doc,
    id: crypto.randomUUID(),
    name: name.slice(0, 200),
    createdAt: now,
    updatedAt: now,
  }
}

/** Validates a downloaded document with the project-format schema. */
export function parseCloudDocument(raw: unknown): ProjectDocument {
  const result = parseProject(JSON.stringify(raw))
  if (!result.ok) throw new Error(`The cloud project could not be read: ${result.error}`)
  return result.project
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

export function formatWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  const diff = now.getTime() - date.getTime()
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`
  const sameDay = date.toDateString() === now.toDateString()
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `today ${time}`
  return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ${time}`
}
