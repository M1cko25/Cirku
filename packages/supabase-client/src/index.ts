import {
  createClient,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js'
import type { Database } from './database.types'

export type { Database, Json, Tables, TablesInsert, TablesUpdate, Enums } from './database.types'

export type { Session, User } from '@supabase/supabase-js'

export type CirkuSupabase = SupabaseClient<Database>

export interface SupabaseEnv {
  url: string
  /** Publishable key (sb_publishable_...) or the legacy anon key. Never the secret/service-role key. */
  publishableKey: string
}

/** Reads the public Supabase settings. Only the publishable/anon key may reach the app (AGENTS.md). */
export function readSupabaseEnv(env: Record<string, string | undefined>): SupabaseEnv | null {
  const url = env.VITE_SUPABASE_URL
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY
  if (!url || !publishableKey) return null
  if (publishableKey.startsWith('sb_secret_')) {
    throw new Error('A Supabase secret key must never be used in the app. Use the publishable key.')
  }
  return { url, publishableKey }
}

export function createSupabase(
  env: SupabaseEnv,
  options?: SupabaseClientOptions<'public'>,
): CirkuSupabase {
  return createClient<Database>(env.url, env.publishableKey, options)
}
