import { createClient } from '@supabase/supabase-js'
import { localEnv } from './localEnv.mjs'

export const env = localEnv()

export function anonClient() {
  return createClient(env.API_URL, env.PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** A fresh signed-in user (local stack: email confirmation is off). */
export async function newUser(label) {
  const client = anonClient()
  const email = `rls-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
  const { data, error } = await client.auth.signUp({ email, password: 'rls-test-password-1' })
  if (error) throw error
  return { client, id: data.user.id, email }
}

export function doc(name, extra = {}) {
  return { id: crypto.randomUUID(), name, schemaVersion: 1, ...extra }
}

export async function syncProject(user, name, extra) {
  const d = doc(name, extra)
  const { data, error } = await user.client.rpc('save_project_version', {
    p_local_id: d.id,
    p_title: name,
    p_document: d,
    p_device_name: 'TEST-PC',
  })
  if (error) throw error
  return { ...data, localId: d.id }
}
