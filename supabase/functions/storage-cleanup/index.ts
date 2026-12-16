// Cirku Edge Function `storage-cleanup` (ADR-039).
//   POST (signed-in user)  -> removes that user's queued, unreferenced files
//   POST (service role)    -> the same for every user (for an optional schedule)
// Files are queued by database triggers when projects, versions, assets or custom parts are deleted.
// Supabase blocks deleting storage.objects in SQL, so the Storage API removes them here. Which files
// may go is decided in the database (storage_cleanup_claim), never by the caller.
import { adminClient, corsHeaders, errorJson, getCaller, json } from '../_shared/http.ts'

const BATCH = 200

/** True when the request carries this project's service role / secret key (scheduled runs). */
function isServiceRequest(req: Request): boolean {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return false
  const keys = [Deno.env.get('SUPABASE_SECRET_KEY'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')]
  return keys.some((key) => !!key && key === token)
}

interface Claimed {
  queue_id: number
  bucket: string
  object_name: string
}

async function cleanUp(owner: string | null) {
  const admin = adminClient()
  const { error: sweepError } = await admin.rpc('storage_cleanup_enqueue_orphans', {
    p_owner: owner,
  })
  if (sweepError) throw new Error(sweepError.message)

  const { data, error } = await admin.rpc('storage_cleanup_claim', {
    p_owner: owner,
    p_limit: BATCH,
  })
  if (error) throw new Error(error.message)
  const claimed = (data ?? []) as Claimed[]

  const byBucket = new Map<string, Claimed[]>()
  for (const row of claimed) {
    if (!byBucket.has(row.bucket)) byBucket.set(row.bucket, [])
    byBucket.get(row.bucket)!.push(row)
  }

  const done: number[] = []
  const failed: { id: number; error: string }[] = []
  for (const [bucket, rows] of byBucket) {
    // Removing a file that is already gone is not an error.
    const { error: removeError } = await admin.storage
      .from(bucket)
      .remove(rows.map((r) => r.object_name))
    for (const row of rows) {
      if (removeError) failed.push({ id: row.queue_id, error: removeError.message })
      else done.push(row.queue_id)
    }
  }

  if (claimed.length > 0) {
    const { error: finishError } = await admin.rpc('storage_cleanup_finish', {
      p_done: done,
      p_failed: failed,
    })
    if (finishError) throw new Error(finishError.message)
  }
  return { removed: done.length, failed: failed.length, more: claimed.length === BATCH }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return errorJson(405, 'method', 'Use POST.')

  let owner: string | null
  if (isServiceRequest(req)) {
    owner = null
  } else {
    const caller = await getCaller(req)
    if (!caller) return errorJson(401, 'not_signed_in', 'Sign in to clean up your cloud storage.')
    owner = caller.id
  }

  try {
    return json(await cleanUp(owner))
  } catch (err) {
    console.error('storage-cleanup failed', err)
    return errorJson(500, 'cleanup_failed', 'Cloud storage cleanup failed. It will be retried.')
  }
})
