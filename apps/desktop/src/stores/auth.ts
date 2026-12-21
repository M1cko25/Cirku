import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Platform } from '@cirku/ui'
import type { User } from '@cirku/supabase-client'
import {
  completeSignIn,
  friendlyAuthError,
  isValidEmail,
  sendMagicLink,
  startOAuthSignIn,
  type OAuthProviderId,
} from '@/services/cloud/authService'
import { cloudErrorMessage, getSupabase } from '@/services/cloud/supabaseService'
import { useToastsStore } from '@/stores/toasts'

export type AuthStatus = 'loading' | 'unavailable' | 'signed-out' | 'signed-in'
export type PendingSignIn = OAuthProviderId | 'email' | null

export interface ProfileInfo {
  displayName: string
  avatarUrl: string | null
}

/**
 * Account state (step 4.2, Accounts and Cloud v1 section A). Cirku works fully signed out;
 * `unavailable` means this build has no Supabase settings (.env), so cloud features are hidden.
 */
export const useAuthStore = defineStore('auth', () => {
  const status = ref<AuthStatus>('loading')
  const user = shallowRef<User | null>(null)
  const profile = ref<ProfileInfo | null>(null)
  const signInOpen = ref(false)
  const pending = ref<PendingSignIn>(null)
  const emailSentTo = ref<string | null>(null)
  const error = ref<string | null>(null)
  /** "Sign out of Cirku?" confirmation (Accounts and Cloud v1, section A). */
  const signOutConfirmOpen = ref(false)
  /** Called once after a successful sign-in from the dialog (e.g. Share waits for it). */
  let afterSignIn: (() => void) | null = null
  let initialised = false

  const isSignedIn = computed(() => status.value === 'signed-in')
  const email = computed(() => user.value?.email ?? null)
  const displayName = computed(
    () => profile.value?.displayName || email.value?.split('@')[0] || 'Account',
  )
  const initials = computed(() => {
    const name = displayName.value.trim()
    const parts = name.split(/[\s._-]+/).filter(Boolean)
    const letters = parts.length >= 2 ? `${parts[0]![0]}${parts[1]![0]}` : name.slice(0, 2)
    return letters.toUpperCase()
  })
  const avatarUrl = computed(
    () =>
      profile.value?.avatarUrl ??
      (user.value?.user_metadata?.avatar_url as string | undefined) ??
      null,
  )
  /** A picture URL that failed to load (blocked or gone): show initials instead of a broken image. */
  const brokenAvatarUrl = ref<string | null>(null)
  const avatarSrc = computed(() =>
    avatarUrl.value && avatarUrl.value !== brokenAvatarUrl.value ? avatarUrl.value : null,
  )
  function markAvatarBroken() {
    brokenAvatarUrl.value = avatarUrl.value
  }

  async function loadProfile(platform: Platform) {
    const client = getSupabase(platform)
    if (!client || !user.value) return
    const { data } = await client
      .from('profiles')
      .select('display_name, avatar_url')
      .eq('id', user.value.id)
      .maybeSingle()
    profile.value = data
      ? { displayName: data.display_name ?? '', avatarUrl: data.avatar_url }
      : null
  }

  async function init(platform: Platform) {
    if (initialised) return
    initialised = true
    const client = getSupabase(platform)
    if (!client) {
      status.value = 'unavailable'
      return
    }
    client.auth.onAuthStateChange((event, session) => {
      const next = session?.user ?? null
      const wasSignedIn = status.value === 'signed-in'
      user.value = next
      status.value = next ? 'signed-in' : 'signed-out'
      if (!next) profile.value = null
      if (next && (event === 'SIGNED_IN' || event === 'USER_UPDATED') && !wasSignedIn) {
        // Supabase forbids awaiting other client calls inside this callback.
        setTimeout(() => void loadProfile(platform), 0)
      }
    })
    try {
      const { data } = await client.auth.getSession()
      user.value = data.session?.user ?? null
      status.value = user.value ? 'signed-in' : 'signed-out'
      if (user.value) await loadProfile(platform)
    } catch {
      status.value = 'signed-out'
    }
  }

  function openSignIn(then?: () => void) {
    afterSignIn = then ?? null
    error.value = null
    emailSentTo.value = null
    pending.value = null
    signInOpen.value = true
  }

  function closeSignIn() {
    signInOpen.value = false
    pending.value = null
    emailSentTo.value = null
    afterSignIn = null
  }

  function cancelPending() {
    pending.value = null
    emailSentTo.value = null
    error.value = null
  }

  async function signInWithProvider(platform: Platform, provider: OAuthProviderId) {
    const client = getSupabase(platform)
    if (!client) return
    error.value = null
    pending.value = provider
    try {
      await startOAuthSignIn(client, platform, provider)
    } catch (err) {
      pending.value = null
      error.value = friendlyAuthError(cloudErrorMessage(err))
    }
  }

  async function signInWithEmail(platform: Platform, address: string) {
    const client = getSupabase(platform)
    if (!client) return
    if (!isValidEmail(address)) {
      error.value = 'Enter a valid email address.'
      return
    }
    error.value = null
    pending.value = 'email'
    try {
      await sendMagicLink(client, address)
      emailSentTo.value = address.trim()
    } catch (err) {
      pending.value = null
      error.value = friendlyAuthError(cloudErrorMessage(err))
    }
  }

  /** Handles `cirku://auth-callback` from the system browser. */
  async function handleAuthCallback(
    platform: Platform,
    code: string | null,
    callbackError: string | null,
  ) {
    const client = getSupabase(platform)
    if (!client) return
    if (callbackError || !code) {
      error.value = friendlyAuthError(callbackError ?? 'Sign-in was cancelled.')
      pending.value = null
      signInOpen.value = true
      return
    }
    try {
      await completeSignIn(client, code)
      const { data } = await client.auth.getUser()
      user.value = data.user
      status.value = data.user ? 'signed-in' : 'signed-out'
      await loadProfile(platform)
      signInOpen.value = false
      pending.value = null
      emailSentTo.value = null
      useToastsStore().show(`Signed in as ${email.value ?? displayName.value}`, 'success')
      const then = afterSignIn
      afterSignIn = null
      then?.()
    } catch (err) {
      pending.value = null
      error.value = friendlyAuthError(cloudErrorMessage(err))
      signInOpen.value = true
    }
  }

  /** Both Sign out entry points (avatar menu, Settings → Account) ask first. */
  function requestSignOut() {
    if (isSignedIn.value) signOutConfirmOpen.value = true
  }

  function cancelSignOut() {
    signOutConfirmOpen.value = false
  }

  async function confirmSignOut(platform: Platform) {
    signOutConfirmOpen.value = false
    await signOut(platform)
  }

  async function signOut(platform: Platform) {
    const client = getSupabase(platform)
    if (!client) return
    await client.auth.signOut({ scope: 'local' })
    user.value = null
    profile.value = null
    status.value = 'signed-out'
    useToastsStore().show('Signed out')
  }

  /** Deletes the account and all cloud data (Edge Function `delete-account`). Local files stay. */
  async function deleteAccount(platform: Platform): Promise<string | null> {
    const client = getSupabase(platform)
    if (!client) return 'Cloud is not configured.'
    const { error: fnError } = await client.functions.invoke('delete-account', { method: 'POST' })
    if (fnError) return cloudErrorMessage(fnError)
    await client.auth.signOut({ scope: 'local' })
    user.value = null
    profile.value = null
    status.value = 'signed-out'
    useToastsStore().show('Account deleted. Your local projects are still on this PC.')
    return null
  }

  return {
    status,
    user,
    profile,
    signInOpen,
    signOutConfirmOpen,
    pending,
    emailSentTo,
    error,
    isSignedIn,
    email,
    displayName,
    initials,
    avatarUrl,
    avatarSrc,
    markAvatarBroken,
    init,
    loadProfile,
    openSignIn,
    closeSignIn,
    cancelPending,
    signInWithProvider,
    signInWithEmail,
    handleAuthCallback,
    requestSignOut,
    cancelSignOut,
    confirmSignOut,
    signOut,
    deleteAccount,
  }
})
