import type { Platform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import { CLOUD_LIMITS } from '@/services/cloud/cloudLimits'
import { getSupabase } from '@/services/cloud/supabaseService'

export const THUMBNAILS_BUCKET = 'thumbnails'

/** Public URL of a project thumbnail (the thumbnails bucket is public read). */
export function thumbnailPublicUrl(
  platform: Platform,
  path: string,
  version?: string,
): string | null {
  const client = getSupabase(platform)
  if (!client) return null
  const url = client.storage.from(THUMBNAILS_BUCKET).getPublicUrl(path).data.publicUrl
  return version ? `${url}?v=${encodeURIComponent(version)}` : url
}

/** Uploads `<uid>/<projectId>.png` and points the project at it. Best effort. */
export async function uploadProjectThumbnail(
  client: CirkuSupabase,
  ownerId: string,
  projectId: string,
  png: Blob,
): Promise<string | null> {
  if (png.size === 0 || png.size > CLOUD_LIMITS.thumbnailBytes) return null
  const path = `${ownerId}/${projectId}.png`
  const { error } = await client.storage
    .from(THUMBNAILS_BUCKET)
    .upload(path, png, { contentType: 'image/png', upsert: true, cacheControl: '60' })
  if (error) return null
  const { error: rowError } = await client
    .from('projects')
    .update({ thumbnail_path: path })
    .eq('id', projectId)
  return rowError ? null : path
}

/** Short-lived download URL for a private object the caller may read (signed URLs, step 4.4). */
export async function signedAssetUrl(
  client: CirkuSupabase,
  bucket: string,
  path: string,
  expiresInSeconds = 600,
): Promise<string | null> {
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, expiresInSeconds)
  return error ? null : data.signedUrl
}
