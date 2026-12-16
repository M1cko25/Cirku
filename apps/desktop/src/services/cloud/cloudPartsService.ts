import type { CirkuSupabase, SupabaseEnv } from '@cirku/supabase-client'
import { writeCirkuPart, type CustomPartPackage } from '@cirku/parts/custom'
import { assertUploadSize, CloudLimitError } from '@/services/cloud/cloudLimits'
import { limitMessage } from '@/services/cloud/cloudProjectsService'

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
}

export function partStoragePath(ownerId: string, partId: string): string {
  return `${ownerId}/${partId}.cirkupart`
}

export async function listMyCloudParts(
  client: CirkuSupabase,
  ownerId: string,
): Promise<CloudPartRow[]> {
  const { data, error } = await client
    .from('custom_parts')
    .select('id, part_id, visibility, size_bytes, updated_at')
    .eq('owner_id', ownerId)
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    id: r.id,
    partId: r.part_id,
    visibility: r.visibility,
    sizeBytes: r.size_bytes,
    updatedAt: r.updated_at,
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

export async function uploadCustomPart(
  client: CirkuSupabase,
  env: SupabaseEnv,
  ownerId: string,
  pkg: CustomPartPackage,
  visibility: Exclude<PartVisibility, 'only-me'>,
  onProgress: (fraction: number) => void,
): Promise<void> {
  const bytes = writeCirkuPart(pkg)
  assertUploadSize('part', bytes.byteLength, pkg.manifest.name)
  const { data: session } = await client.auth.getSession()
  const token = session.session?.access_token
  if (!token) throw new Error('Sign in to upload parts.')
  const path = partStoragePath(ownerId, pkg.manifest.id)
  const row = {
    owner_id: ownerId,
    part_id: pkg.manifest.id,
    name: pkg.manifest.name.slice(0, 100),
    visibility,
    version: pkg.meta.updatedAt || pkg.meta.createdAt || null,
    licence: null,
    source: pkg.meta.origin,
    verified: pkg.meta.verified,
    storage_path: `${PARTS_BUCKET}/${path}`,
    size_bytes: bytes.byteLength,
  }
  // The row first: it enforces the daily upload limit before any bytes are sent.
  const { error: rowError } = await client
    .from('custom_parts')
    .upsert(row, { onConflict: 'owner_id,part_id' })
  if (rowError) {
    const limit = limitMessage(rowError.message)
    throw limit ? new CloudLimitError(limit) : new Error(rowError.message)
  }
  try {
    await uploadWithProgress(env, token, PARTS_BUCKET, path, bytes, onProgress)
  } catch (err) {
    const { data: hasRoom } = await client.rpc('storage_has_room')
    if (hasRoom === false) {
      await client
        .from('custom_parts')
        .delete()
        .eq('owner_id', ownerId)
        .eq('part_id', pkg.manifest.id)
      throw new CloudLimitError(
        'Your cloud storage is full (500 MB). Delete old cloud projects to make room.',
      )
    }
    throw err
  }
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

/** Back to "Only me": the cloud copy is deleted; the local part is untouched. */
export async function removeCloudPart(
  client: CirkuSupabase,
  ownerId: string,
  partId: string,
): Promise<void> {
  await client.storage.from(PARTS_BUCKET).remove([partStoragePath(ownerId, partId)])
  const { error } = await client
    .from('custom_parts')
    .delete()
    .eq('owner_id', ownerId)
    .eq('part_id', partId)
  if (error) throw new Error(error.message)
}
