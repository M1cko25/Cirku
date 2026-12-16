import type { CirkuSupabase, SupabaseEnv } from '@cirku/supabase-client'
import { writeCirkuPart, type CustomPartPackage } from '@cirku/parts/custom'
import { assertUploadSize, CloudLimitError } from '@/services/cloud/cloudLimits'
import { limitMessage } from '@/services/cloud/cloudProjectsService'
import { sha256Hex } from '@/services/cloud/cloudDocument'

/** "Only me" keeps the part local; the others upload it (Accounts and Cloud v1, section D). */
export type PartVisibility = 'only-me' | 'private' | 'unlisted' | 'public'

export const PART_VISIBILITY_OPTIONS: readonly {
  value: PartVisibility
  label: string
  hint: string
}[] = [
  { value: 'only-me', label: 'Only me', hint: 'Stays on this PC' },
  { value: 'private', label: 'Private in my cloud', hint: 'Only you, on any PC' },
  { value: 'unlisted', label: 'Unlisted (anyone with link)', hint: 'Not listed anywhere' },
  { value: 'public', label: 'Public', hint: 'Anyone can find and use it' },
]

export const PARTS_BUCKET = 'parts'

export interface CloudPartRow {
  id: string
  partId: string
  visibility: Exclude<PartVisibility, 'only-me'>
  sizeBytes: number
  updatedAt: string
  /** `meta.updatedAt` (or createdAt) of the uploaded package. */
  version: string | null
  /** SHA-256 of the uploaded `.cirkupart`; null for uploads made before ADR-040. */
  contentSha256: string | null
}

/**
 * Path inside the parts bucket. Each upload has its own file named after its content hash
 * (ADR-040), so a new version never overwrites the file someone may be downloading; the old file
 * is removed by storage cleanup once no row refers to it (ADR-039).
 */
export function partStoragePath(ownerId: string, partId: string, contentSha256: string): string {
  return `${ownerId}/${partId}/${contentSha256}.cirkupart`
}

/** The uploaded bytes and their hash for a local package (`writeCirkuPart` is deterministic). */
export async function packagePartForUpload(
  pkg: CustomPartPackage,
): Promise<{ bytes: Uint8Array; contentSha256: string }> {
  const bytes = writeCirkuPart(pkg)
  return { bytes, contentSha256: await sha256Hex(bytes) }
}

/**
 * Has the local part changed since it was uploaded? By content hash; uploads made before hashes
 * were stored fall back to the package's `updatedAt`.
 */
export function partChangedSinceUpload(
  uploaded: Pick<CloudPartRow, 'version' | 'contentSha256'>,
  local: { contentSha256: string; version: string | null },
): boolean {
  if (uploaded.contentSha256) return uploaded.contentSha256 !== local.contentSha256
  return (uploaded.version ?? null) !== (local.version ?? null)
}

export function packageVersion(pkg: CustomPartPackage): string | null {
  return pkg.meta.updatedAt || pkg.meta.createdAt || null
}

export async function listMyCloudParts(
  client: CirkuSupabase,
  ownerId: string,
): Promise<CloudPartRow[]> {
  const { data, error } = await client
    .from('custom_parts')
    .select('id, part_id, visibility, size_bytes, updated_at, version, content_sha256')
    .eq('owner_id', ownerId)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    partId: r.part_id,
    visibility: r.visibility,
    sizeBytes: r.size_bytes,
    updatedAt: r.updated_at,
    version: r.version,
    contentSha256: r.content_sha256,
  }))
}

/** Uploads bytes with progress (supabase-js has no upload progress), as the signed-in user. */
export function uploadWithProgress(
  env: SupabaseEnv,
  accessToken: string,
  bucket: string,
  path: string,
  bytes: Uint8Array,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    xhr.open('POST', `${env.url.replace(/\/$/, '')}/storage/v1/object/${bucket}/${encoded}`)
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`)
    xhr.setRequestHeader('apikey', env.publishableKey)
    xhr.setRequestHeader('x-upsert', 'true')
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve()
      } else {
        let message = `Upload failed (${xhr.status}).`
        try {
          const body = JSON.parse(xhr.responseText) as { message?: string; error?: string }
          message = body.message || body.error || message
        } catch {
          // keep the status message
        }
        reject(new Error(message))
      }
    }
    xhr.onerror = () =>
      reject(new Error("Can't reach the Cirku cloud. Check your internet connection."))
    xhr.send(bytes as unknown as XMLHttpRequestBodyInit)
  })
}

/**
 * Uploads a part's package (first upload or "Upload new version") and returns what is now in the
 * cloud. The file goes first, under its content hash, then the row is pointed at it: until the row
 * changes, the previous version stays complete and downloadable. If the row is refused (daily
 * limit, removal in progress) the new file is deleted again.
 */
export async function uploadCustomPart(
  client: CirkuSupabase,
  env: SupabaseEnv,
  ownerId: string,
  pkg: CustomPartPackage,
  visibility: Exclude<PartVisibility, 'only-me'>,
  onProgress: (fraction: number) => void,
): Promise<Pick<CloudPartRow, 'version' | 'contentSha256'>> {
  const { bytes, contentSha256 } = await packagePartForUpload(pkg)
  assertUploadSize('part', bytes.byteLength, pkg.manifest.name)
  const { data: session } = await client.auth.getSession()
  const token = session.session?.access_token
  if (!token) throw new Error('Sign in to upload parts.')
  const path = partStoragePath(ownerId, pkg.manifest.id, contentSha256)
  const storagePath = `${PARTS_BUCKET}/${path}`
  const { data: existing } = await client
    .from('custom_parts')
    .select('storage_path')
    .eq('owner_id', ownerId)
    .eq('part_id', pkg.manifest.id)
    .maybeSingle()
  try {
    await uploadWithProgress(env, token, PARTS_BUCKET, path, bytes, onProgress)
  } catch (err) {
    const { data: hasRoom } = await client.rpc('storage_has_room')
    if (hasRoom === false) {
      throw new CloudLimitError(
        'Your cloud storage is full (500 MB). Delete old cloud projects to make room.',
      )
    }
    throw err
  }
  const version = packageVersion(pkg)
  const row = {
    owner_id: ownerId,
    part_id: pkg.manifest.id,
    name: pkg.manifest.name.slice(0, 100),
    visibility,
    version,
    licence: null,
    source: pkg.meta.origin,
    verified: pkg.meta.verified,
    storage_path: storagePath,
    content_sha256: contentSha256,
    size_bytes: bytes.byteLength,
  }
  const { error: rowError } = await client
    .from('custom_parts')
    .upsert(row, { onConflict: 'owner_id,part_id' })
  if (rowError) {
    // Nothing refers to the new file; remove it unless the row already pointed at it.
    if (existing?.storage_path !== storagePath) {
      await client.storage.from(PARTS_BUCKET).remove([path])
    }
    const limit = limitMessage(rowError.message)
    throw limit ? new CloudLimitError(limit) : new Error(rowError.message)
  }
  return { version, contentSha256 }
}

export async function setCloudPartVisibility(
  client: CirkuSupabase,
  ownerId: string,
  partId: string,
  visibility: Exclude<PartVisibility, 'only-me'>,
): Promise<void> {
  const { error } = await client
    .from('custom_parts')
    .update({ visibility })
    .eq('owner_id', ownerId)
    .eq('part_id', partId)
  if (error) throw new Error(error.message)
}

/**
 * Back to "Only me": the cloud row is deleted; the local part is untouched. Deleting the row
 * queues its file, which storage cleanup removes (ADR-039).
 */
export async function removeCloudPart(
  client: CirkuSupabase,
  ownerId: string,
  partId: string,
): Promise<void> {
  const { error } = await client
    .from('custom_parts')
    .delete()
    .eq('owner_id', ownerId)
    .eq('part_id', partId)
  if (error) throw new Error(error.message)
}
