/** Pure helpers for the share landing page (tested in share.test.ts). */
import type { SharedFirmware } from '@/services/cloud/shareFirmware'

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

/** What `GET /functions/v1/share?slug=` returns (see supabase/functions/share). */
export interface SharePayload extends ShareInfo {
  document: unknown
  /** `cirku-asset:` ref -> path relative to the Supabase URL (`/storage/v1/...`). */
  signed_paths: Record<string, string>
  /** Compiled code per board, uploaded by the app on Share (ADR-113); missing on older links. */
  firmware?: SharedFirmware
}

/** Messages shown on the error screen; the first three are the original landing-page texts. */
export const MESSAGES = {
  invalid: 'This share link is not valid.',
  notSetUp: 'This page is not set up yet (missing Supabase settings).',
  gone: 'This share link was switched off or does not exist.',
  failed: 'The project could not be loaded.',
} as const

/** Calls the public share Edge Function with the publishable key (no sign-in, no cookies). */
export async function fetchShare(
  supabaseUrl: string,
  publishableKey: string,
  slug: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SharePayload> {
  const res = await fetchImpl(
    `${supabaseUrl.replace(/\/$/, '')}/functions/v1/share?slug=${encodeURIComponent(slug)}`,
    { headers: { apikey: publishableKey }, credentials: 'omit' },
  )
  if (res.status === 404) throw new Error(MESSAGES.gone)
  if (res.status === 400) throw new Error(MESSAGES.invalid)
  if (!res.ok) throw new Error(`The project could not be loaded (${res.status}).`)
  const body = (await res.json()) as SharePayload | null
  if (!body || typeof body !== 'object' || !body.document) throw new Error(MESSAGES.gone)
  return { ...body, signed_paths: body.signed_paths ?? {} }
}
