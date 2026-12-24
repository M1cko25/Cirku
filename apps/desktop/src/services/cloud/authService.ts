import type { Platform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'

export const AUTH_CALLBACK_URL = 'cirku://auth-callback'

export type OAuthProviderId = 'github' | 'google'

export type DeepLink =
  | { kind: 'auth-callback'; code: string | null; error: string | null }
  | { kind: 'open'; slug: string }
  | { kind: 'market'; id: string }

const SLUG_RE = /^[A-Za-z0-9]{10,32}$/
const LISTING_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * Parses `cirku://auth-callback?code=...`, `cirku://open/<slug>` and `cirku://market/<listing id>`;
 * anything else is null.
 */
export function parseDeepLink(raw: string): DeepLink | null {
  const url = raw.trim()
  const lower = url.toLowerCase()
  if (lower.startsWith('cirku://auth-callback')) {
    const rest = url.slice('cirku://auth-callback'.length)
    const params = new URLSearchParams()
    // The code may arrive in the query (?code=) or, for errors, in the fragment (#error=).
    for (const part of rest.split(/[?#]/).slice(1)) {
      new URLSearchParams(part).forEach((value, key) => params.set(key, value))
    }
    const error = params.get('error_description') || params.get('error')
    return { kind: 'auth-callback', code: params.get('code'), error: error || null }
  }
  if (lower.startsWith('cirku://open/')) {
    const slug = url.slice('cirku://open/'.length).split(/[/?#]/)[0]?.trim()
    if (slug && SLUG_RE.test(slug)) return { kind: 'open', slug }
  }
  if (lower.startsWith('cirku://market/')) {
    const id = url.slice('cirku://market/'.length).split(/[/?#]/)[0]
    if (id && LISTING_RE.test(id)) return { kind: 'market', id }
  }
  return null
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

/** Sends the magic link. The link opens `cirku://auth-callback?code=...` (PKCE). */
export async function sendMagicLink(client: CirkuSupabase, email: string): Promise<void> {
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: AUTH_CALLBACK_URL, shouldCreateUser: true },
  })
  if (error) throw error
}

/** Starts GitHub / Google sign-in in the system browser (PKCE; never inside the app webview). */
export async function startOAuthSignIn(
  client: CirkuSupabase,
  platform: Platform,
  provider: OAuthProviderId,
): Promise<void> {
  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: { redirectTo: AUTH_CALLBACK_URL, skipBrowserRedirect: true },
  })
  if (error) throw error
  if (!data.url) throw new Error('Sign-in could not start.')
  await platform.openExternalUrl(data.url)
}

export async function completeSignIn(client: CirkuSupabase, code: string): Promise<void> {
  const { error } = await client.auth.exchangeCodeForSession(code)
  if (error) throw error
}

export function friendlyAuthError(message: string): string {
  if (/rate limit|too many/i.test(message)) {
    return 'Too many sign-in emails. Wait a minute and try again.'
  }
  if (/code verifier|both auth code and code verifier/i.test(message)) {
    return 'This sign-in link was started on another PC or has already been used. Start again here.'
  }
  if (/expired|invalid/i.test(message)) return 'This sign-in link has expired. Send a new one.'
  if (/provider is not enabled|Unsupported provider/i.test(message)) {
    return 'This sign-in option is not set up yet. Use the email link for now.'
  }
  return message
}
