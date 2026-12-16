/** Pure helpers for the share landing page (tested in share.test.ts). */

export const DOWNLOAD_URL = 'https://github.com/M1cko25/Cirku/releases/latest'
const SLUG_RE = /^[A-Za-z0-9]{10,32}$/

/** The slug from `/p/<slug>` (or `?s=<slug>` on hosts without rewrites). */
export function slugFromLocation(pathname: string, search: string): string | null {
  const fromPath = /\/p\/([^/?#]+)\/?$/.exec(pathname)?.[1]
  const candidate = fromPath ?? new URLSearchParams(search).get('s')
  return candidate && SLUG_RE.test(candidate) ? candidate : null
}

export function deepLink(slug: string): string {
  return `cirku://open/${slug}`
}

export interface ShareInfo {
  slug: string
  title: string
  owner_name: string
  thumbnail_path: string | null
  updated_at: string
}

export function thumbnailUrl(
  supabaseUrl: string,
  path: string | null,
  version?: string,
): string | null {
  if (!path) return null
  const base = supabaseUrl.replace(/\/$/, '')
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `${base}/storage/v1/object/public/thumbnails/${encoded}${version ? `?v=${encodeURIComponent(version)}` : ''}`
}

export type DetectedOs = 'windows' | 'macos' | 'linux' | null

export function detectOs(userAgent: string): DetectedOs {
  const ua = userAgent.toLowerCase()
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos'
  if (ua.includes('linux') && !ua.includes('android')) return 'linux'
  return null
}

/** Calls the public `get_share_info` function with the publishable key (no sign-in needed). */
export async function fetchShareInfo(
  supabaseUrl: string,
  publishableKey: string,
  slug: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ShareInfo | null> {
  const res = await fetchImpl(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/get_share_info`, {
    method: 'POST',
    headers: {
      apikey: publishableKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_slug: slug }),
  })
  if (!res.ok) throw new Error(`The project could not be loaded (${res.status}).`)
  return (await res.json()) as ShareInfo | null
}
