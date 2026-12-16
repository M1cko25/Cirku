import type { CirkuSupabase } from '@cirku/supabase-client'

/**
 * Asks the `storage-cleanup` Edge Function to remove this user's files that nothing uses any more
 * (ADR-039). Which files go is decided by the database; the app only says "now is a good time".
 * Best effort: files waiting for removal already stop counting in storage_used(), and the next
 * request picks up anything left.
 */
export const STORAGE_CLEANUP_FUNCTION = 'storage-cleanup'
/** Unforced requests (after a sync, on sign-in) run at most this often. */
export const STORAGE_CLEANUP_INTERVAL_MS = 10 * 60 * 1000

let lastRequestAt = Number.NEGATIVE_INFINITY

export async function requestStorageCleanup(
  client: CirkuSupabase,
  options: { force?: boolean; now?: number } = {},
): Promise<boolean> {
  const now = options.now ?? Date.now()
  if (!options.force && now - lastRequestAt < STORAGE_CLEANUP_INTERVAL_MS) return false
  lastRequestAt = now
  try {
    const { error } = await client.functions.invoke(STORAGE_CLEANUP_FUNCTION, { method: 'POST' })
    return !error
  } catch {
    return false
  }
}

export function resetStorageCleanupForTests(): void {
  lastRequestAt = Number.NEGATIVE_INFINITY
}
