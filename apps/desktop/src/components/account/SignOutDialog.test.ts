import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import type { CirkuSupabase, User } from '@cirku/supabase-client'
import { resetSupabaseForTests, setSupabaseForTests } from '@/services/cloud/supabaseService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useProjectStore } from '@/stores/project'
import { useToastsStore } from '@/stores/toasts'
import AccountButton from './AccountButton.vue'
import AccountSettingsSection from './AccountSettingsSection.vue'
import SignOutDialog from './SignOutDialog.vue'

const signOut = vi.fn(async () => ({ error: null }))
const mounted: VueWrapper[] = []

function mountIt<T>(component: T) {
  const wrapper = mount(component as never, {
    attachTo: document.body,
    global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
  })
  mounted.push(wrapper)
  return wrapper
}

function dialog() {
  return document.body.querySelector('[data-testid="sign-out-dialog"]')
}

function unsyncedLine() {
  return document.body.querySelector('[data-testid="sign-out-unsynced"]')?.textContent?.trim()
}

async function click(testId: string) {
  ;(document.body.querySelector(`[data-testid="${testId}"]`) as HTMLElement).click()
  await nextTick()
}

describe('sign-out confirmation', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    setActivePinia(createPinia())
    signOut.mockClear()
    setSupabaseForTests({ auth: { signOut } } as unknown as CirkuSupabase)
    const auth = useAuthStore()
    auth.status = 'signed-in'
    auth.user = { id: 'user-1', email: 'me@example.com' } as User
  })

  afterEach(() => {
    while (mounted.length) mounted.pop()!.unmount()
    resetSupabaseForTests()
  })

  it('Sign out in Settings → Account opens the dialog instead of signing out', async () => {
    mountIt(SignOutDialog)
    const settings = mountIt(AccountSettingsSection)
    await settings.get('[data-testid="account-sign-out"]').trigger('click')
    await nextTick()
    expect(dialog()?.textContent).toContain('Sign out of Cirku?')
    expect(dialog()?.textContent).toContain(
      'Your projects stay on this PC. Cloud sync stops until you sign in again.',
    )
    expect(signOut).not.toHaveBeenCalled()
  })

  it('Sign out in the avatar menu opens the dialog', async () => {
    mountIt(SignOutDialog)
    const button = mountIt(AccountButton)
    await button.get('[data-testid="top-bar-avatar"]').trigger('keydown', { key: 'Enter' })
    await nextTick()
    ;(document.body.querySelector('[data-testid="sign-out"]') as HTMLElement).click()
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    expect(signOut).not.toHaveBeenCalled()
  })

  it('shows no unsynced line when everything is synced', async () => {
    useCloudSyncStore().syncState = 'synced'
    mountIt(SignOutDialog)
    useAuthStore().requestSignOut()
    await nextTick()
    expect(dialog()).not.toBeNull()
    expect(unsyncedLine()).toBeUndefined()
  })

  it('counts edits since the last sync of a project kept in the cloud', async () => {
    const cloud = useCloudSyncStore()
    cloud.syncState = 'synced'
    const project = useProjectStore()
    project.run('rename_project', { name: 'A' })
    project.run('rename_project', { name: 'B' })
    project.run('rename_project', { name: 'C' })
    mountIt(SignOutDialog)
    useAuthStore().requestSignOut()
    await nextTick()
    expect(cloud.unsyncedChanges).toBe(3)
    expect(unsyncedLine()).toBe('3 changes haven’t synced to the cloud yet. Sign out anyway?')
  })

  it('a save that failed or is waiting offline counts as at least 1 change', async () => {
    const cloud = useCloudSyncStore()
    mountIt(SignOutDialog)
    useAuthStore().requestSignOut()
    for (const state of ['offline', 'error', 'syncing'] as const) {
      cloud.syncState = state
      await nextTick()
      expect(unsyncedLine()).toBe('1 change hasn’t synced to the cloud yet. Sign out anyway?')
    }
  })

  it('projects not kept in the cloud have nothing to sync', async () => {
    const cloud = useCloudSyncStore()
    useProjectStore().run('rename_project', { name: 'Local' })
    for (const state of ['none', 'local-only'] as const) {
      cloud.syncState = state
      expect(cloud.unsyncedChanges).toBe(0)
    }
  })

  it('Cancel keeps you signed in', async () => {
    mountIt(SignOutDialog)
    const auth = useAuthStore()
    auth.requestSignOut()
    await nextTick()
    await click('sign-out-cancel')
    await vi.waitFor(() => expect(auth.signOutConfirmOpen).toBe(false))
    expect(signOut).not.toHaveBeenCalled()
    expect(auth.status).toBe('signed-in')
  })

  it('Sign out signs out and shows the "Signed out" toast', async () => {
    mountIt(SignOutDialog)
    const auth = useAuthStore()
    auth.requestSignOut()
    await nextTick()
    await click('sign-out-confirm')
    await vi.waitFor(() => expect(auth.status).toBe('signed-out'))
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(auth.signOutConfirmOpen).toBe(false)
    expect(useToastsStore().toasts.map((t) => t.message)).toContain('Signed out')
  })
})
