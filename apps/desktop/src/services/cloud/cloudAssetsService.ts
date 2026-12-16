import type { Platform } from '@cirku/ui'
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
