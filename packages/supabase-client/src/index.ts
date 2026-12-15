import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface SupabaseEnv {
  url: string
  anonKey: string
}

/** Reads the public Supabase settings. Only the anon key may ever reach the app (AGENTS.md). */
export function readSupabaseEnv(env: Record<string, string | undefined>): SupabaseEnv | null {
  const url = env.VITE_SUPABASE_URL
  const anonKey = env.VITE_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  return { url, anonKey }
}

export function createSupabase(env: SupabaseEnv): SupabaseClient {
  return createClient(env.url, env.anonKey)
}
