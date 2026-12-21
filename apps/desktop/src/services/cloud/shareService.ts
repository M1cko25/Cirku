import type { CirkuSupabase } from '@cirku/supabase-client'
import { fromCloudDocument } from '@/services/cloud/cloudDocument'
import { limitMessage, parseCloudDocument } from '@/services/cloud/cloudProjectsService'
import type { ProjectDocument } from '@cirku/project-format'

/** The web viewer on GitHub Pages (ADR-088). Pages has no rewrites, so the slug goes in `?s=`. */
export const DEFAULT_SHARE_BASE_URL = 'https://m1cko25.github.io/Cirku/p/?s='

/**
 * https link shown in the Share dialog (the read-only web viewer, steps 4.6 and 8.17).
 * A base ending in `=` (query style, e.g. `.../p/?s=`) gets the slug appended as is;
 * any other base is treated as a folder (`.../p/<slug>`, for hosts with rewrites).
 */
export function shareUrl(slug: string, base?: string): string {
  const configured = base ?? (import.meta.env.VITE_SHARE_BASE_URL as string | undefined)
  const chosen = configured || DEFAULT_SHARE_BASE_URL
  if (chosen.endsWith('=')) return `${chosen}${encodeURIComponent(slug)}`
  return `${chosen.replace(/\/?$/, '/')}${slug}`
}

export function shareDeepLink(slug: string): string {
  return `cirku://open/${slug}`
}

export interface ShareLinkState {
  slug: string
  enabled: boolean
}

async function functionError(error: unknown): Promise<Error> {
  const context = (error as { context?: Response }).context
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as { error?: { message?: string } }
      if (body.error?.message) return new Error(body.error.message)
    } catch {
      // fall through
    }
  }
  return error instanceof Error ? error : new Error('The share link could not be made.')
}

/** Creates (or switches back on) the project's share link via the share Edge Function. */
export async function createShareLink(
  client: CirkuSupabase,
  projectId: string,
): Promise<ShareLinkState> {
  const { data, error } = await client.functions.invoke('share', {
    method: 'POST',
    body: { projectId },
  })
  if (error) throw await functionError(error)
  const body = data as { slug: string; enabled: boolean }
  return { slug: body.slug, enabled: body.enabled }
}

export async function getProjectShareLink(
  client: CirkuSupabase,
  projectId: string,
): Promise<ShareLinkState | null> {
  const { data, error } = await client
    .from('share_links')
    .select('slug, revoked_at')
    .eq('project_id', projectId)
    .is('version_id', null)
    .order('created_at')
    .limit(1)
    .maybeSingle()
  if (error || !data) return null
  return { slug: data.slug, enabled: data.revoked_at === null }
}

export async function setShareLinkEnabled(
  client: CirkuSupabase,
  slug: string,
  enabled: boolean,
): Promise<void> {
  const { error } = await client
    .from('share_links')
    .update({ revoked_at: enabled ? null : new Date().toISOString() })
    .eq('slug', slug)
  if (error) throw new Error(limitMessage(error.message) ?? error.message)
}

export interface SharedProject {
  slug: string
  title: string
  ownerName: string
  document: ProjectDocument
}

/** Loads a shared project for cirku://open/<slug> (works signed out). */
export async function fetchSharedProject(
  client: CirkuSupabase,
  supabaseUrl: string,
  slug: string,
): Promise<SharedProject> {
  const { data, error } = await client.functions.invoke(`share?slug=${encodeURIComponent(slug)}`, {
    method: 'GET',
  })
  if (error) throw await functionError(error)
  const body = data as {
    slug: string
    title: string
    owner_name: string
    document: unknown
    signed_paths?: Record<string, string>
  }
  const base = supabaseUrl.replace(/\/$/, '')
  const signedUrls = Object.fromEntries(
    Object.entries(body.signed_paths ?? {}).map(([ref, path]) => [ref, `${base}${path}`]),
  )
  const document = parseCloudDocument(await fromCloudDocument(client, body.document, signedUrls))
  return { slug: body.slug, title: body.title, ownerName: body.owner_name, document }
}
