import type { Platform } from '@cirku/ui'
import {
  createSupabase,
  readSupabaseEnv,
  type CirkuSupabase,
  type SupabaseEnv,
} from '@cirku/supabase-client'

/** Keychain entry names (letters, digits, `-`, `_`, `.` only; see src-tauri commands/account.rs). */
export const AUTH_STORAGE_KEY = 'cirku-auth'

/**
 * supabase-js storage backed by the OS keychain. If the keychain is unavailable (e.g. no Secret
 * Service on a Linux desktop) the session is kept in memory only: you sign in again next launch,
 * but it is never written to a plain file.
 */
export function createSecureAuthStorage(platform: Platform) {
  const memory = new Map<string, string>()
  let keychainBroken = false
  return {
    async getItem(key: string): Promise<string | null> {
      if (!keychainBroken) {
        try {
          return await platform.secureStoreGet(key)
        } catch {
          keychainBroken = true
        }
      }
      return memory.get(key) ?? null
    },
    async setItem(key: string, value: string): Promise<void> {
      memory.set(key, value)
      if (keychainBroken) return
      try {
        await platform.secureStoreSet(key, value)
      } catch {
        keychainBroken = true
      }
    },
    async removeItem(key: string): Promise<void> {
      memory.delete(key)
      if (keychainBroken) return
      try {
        await platform.secureStoreDelete(key)
      } catch {
        keychainBroken = true
      }
    },
  }
}

let cached: { client: CirkuSupabase; env: SupabaseEnv } | null | undefined

export function readAppSupabaseEnv(): SupabaseEnv | null {
  try {
    return readSupabaseEnv(import.meta.env as Record<string, string | undefined>)
  } catch {
    return null
  }
}

/** The app's one Supabase client, or null when the cloud is not configured (.env missing). */
export function getSupabase(platform: Platform): CirkuSupabase | null {
  if (cached !== undefined) return cached?.client ?? null
  const env = readAppSupabaseEnv()
  if (!env) {
    cached = null
    return null
  }
  const client = createSupabase(env, {
    auth: {
      flowType: 'pkce',
      storageKey: AUTH_STORAGE_KEY,
      storage: createSecureAuthStorage(platform),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  cached = { client, env }
  return client
}

export function getSupabaseEnv(): SupabaseEnv | null {
  return cached?.env ?? readAppSupabaseEnv()
}

/** Tests only. */
export function setSupabaseForTests(client: CirkuSupabase | null, env?: SupabaseEnv): void {
  cached = client
    ? { client, env: env ?? { url: 'http://127.0.0.1:54321', publishableKey: 'x' } }
    : null
}

export function resetSupabaseForTests(): void {
  cached = undefined
}

/** Readable message for a Supabase / fetch error. */
export function cloudErrorMessage(err: unknown): string {
  if (!err) return 'Something went wrong.'
  if (typeof err === 'string') return err
  if (err instanceof Error) {
    if (/Failed to fetch|NetworkError|Load failed/i.test(err.message)) {
      return "Can't reach the Cirku cloud. Check your internet connection."
    }
    return err.message
  }
  if (typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return 'Something went wrong.'
}

export function isOfflineError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  return /Failed to fetch|NetworkError|Load failed|Can't reach/i.test(msg)
}
