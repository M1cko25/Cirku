// Deletes the caller's account and all their cloud data (Settings -> Account -> Delete account).
// Rows cascade from auth.users -> profiles -> projects/assets/custom_parts/...; storage objects
// under the caller's {uid}/ prefix are removed here first.
import { adminClient, corsHeaders, errorJson, getCaller, json } from '../_shared/http.ts'

const BUCKETS = ['models', 'thumbnails', 'parts', 'market-files', 'market-pictures']

async function removeFolder(bucket: string, prefix: string): Promise<void> {
  const admin = adminClient()
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 })
    if (error || !data || data.length === 0) return
    const paths = data.map((o) => `${prefix}/${o.name}`)
    const { error: removeError } = await admin.storage.from(bucket).remove(paths)
    if (removeError) throw removeError
    if (data.length < 1000) return
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return errorJson(405, 'method_not_allowed', 'Use POST.')

  const caller = await getCaller(req)
  if (!caller) return errorJson(401, 'not_signed_in', 'Sign in first.')

  try {
    for (const bucket of BUCKETS) await removeFolder(bucket, caller.id)
    const { error } = await adminClient().auth.admin.deleteUser(caller.id)
    if (error) throw error
    return json({ deleted: true })
  } catch (err) {
    console.error('delete-account failed', err)
    return errorJson(500, 'delete_failed', 'Your account could not be deleted. Try again later.')
  }
})
