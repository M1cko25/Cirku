// Share links (step 4.5).
//   POST { projectId }  (signed in)  -> { slug, enabled }   creates or re-enables the project's link
//   GET  ?slug=<slug>   (anyone)     -> { slug, title, owner_name, thumbnail_path, document, signed_paths }
// The document's binaries (cirku-asset:models/... refs) get short-lived signed URLs, so viewers can
// load a shared project without access to the owner's private bucket.
import { adminClient, corsHeaders, errorJson, json, userClient } from '../_shared/http.ts'

const SLUG_RE = /^[A-Za-z0-9]{10,32}$/
const SIGNED_URL_SECONDS = 60 * 60

function collectRefs(doc: Record<string, unknown> | null): string[] {
  const refs = new Set<string>()
  const scene = doc?.scene as { models?: { glbBase64?: string }[] } | undefined
  for (const m of scene?.models ?? []) {
    if (m.glbBase64?.startsWith('cirku-asset:')) refs.add(m.glbBase64)
  }
  const parts = doc?.customParts as { cirkupartBase64?: string }[] | undefined
  for (const p of parts ?? []) {
    if (p.cirkupartBase64?.startsWith('cirku-asset:')) refs.add(p.cirkupartBase64)
  }
  return [...refs]
}

async function openShare(slug: string): Promise<Response> {
  if (!SLUG_RE.test(slug)) return errorJson(400, 'bad_slug', 'This share link is not valid.')
  const admin = adminClient()
  const { data, error } = await admin.rpc('get_share_document', { p_slug: slug })
  if (error) return errorJson(500, 'share_failed', 'The shared project could not be loaded.')
  if (!data) {
    return errorJson(404, 'not_found', 'This share link was switched off or does not exist.')
  }
  const share = data as Record<string, unknown>
  // Sign only files in the owner's own folder: a document cannot borrow someone else's file (ADR-039).
  const { data: owner } = await admin.rpc('share_owner', { p_slug: slug })
  const ownerPrefix = typeof owner === 'string' ? `${owner}/` : null
  const signed: Record<string, string> = {}
  const byBucket = new Map<string, Map<string, string>>()
  for (const ref of collectRefs(share.document as Record<string, unknown>)) {
    const rest = ref.slice('cirku-asset:'.length)
    const slash = rest.indexOf('/')
    if (slash <= 0) continue
    const bucket = rest.slice(0, slash)
    if (bucket !== 'models' || !ownerPrefix) continue
    if (!rest.slice(slash + 1).startsWith(ownerPrefix)) continue
    if (!byBucket.has(bucket)) byBucket.set(bucket, new Map())
    byBucket.get(bucket)!.set(rest.slice(slash + 1), ref)
  }
  for (const [bucket, paths] of byBucket) {
    const { data: urls } = await admin.storage
      .from(bucket)
      .createSignedUrls([...paths.keys()], SIGNED_URL_SECONDS)
    for (const u of urls ?? []) {
      const ref = u.path ? paths.get(u.path) : undefined
      // Relative to the project URL: inside the local stack the function sees an internal host.
      if (ref && u.signedUrl) signed[ref] = u.signedUrl.slice(u.signedUrl.indexOf('/storage/v1/'))
    }
  }
  return json({ ...share, signed_paths: signed })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const url = new URL(req.url)

  if (req.method === 'GET') {
    return openShare(url.searchParams.get('slug') ?? '')
  }

  if (req.method === 'POST') {
    let projectId: unknown
    try {
      projectId = (await req.json())?.projectId
    } catch {
      return errorJson(400, 'bad_request', 'Send { projectId }.')
    }
    if (typeof projectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(projectId)) {
      return errorJson(400, 'bad_request', 'Send { projectId }.')
    }
    const { data, error } = await userClient(req).rpc('create_share_link', {
      p_project_id: projectId,
    })
    if (error) {
      const limit = /limit:[a-z_]+:(.+)$/s.exec(error.message)
      if (limit) return errorJson(429, 'limit', limit[1].trim())
      if (error.code === '28000') return errorJson(401, 'not_signed_in', 'Sign in to share projects.')
      return errorJson(403, 'not_allowed', error.message)
    }
    return json(data)
  }

  return errorJson(405, 'method_not_allowed', 'Use GET or POST.')
})
