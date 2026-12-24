import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase, User } from '@cirku/supabase-client'
import { resetSupabaseForTests, setSupabaseForTests } from '@/services/cloud/supabaseService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useProjectStore } from '@/stores/project'
import { useShareStore } from '@/stores/share'

beforeEach(() => {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  auth.status = 'signed-in'
  auth.user = { id: 'user-1', email: 'me@example.com' } as User
})

afterEach(() => resetSupabaseForTests())

it('asks the conflict question once, and again only from "Choose a version"', async () => {
  const conflict = {
    status: 'conflict',
    project_id: 'p1',
    current_version_id: 'v9',
    device_name: 'LAPTOP-2',
    created_at: '2026-12-16T10:00:00Z',
  }
  const rpc = vi.fn(async () => ({ data: conflict, error: null }))
  setSupabaseForTests({ rpc } as unknown as CirkuSupabase)
  const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/S.cirku' })
  const cloud = useCloudSyncStore()
  cloud.init(platform)
  useProjectStore().run('rename_project', { name: 'S' })
  const share = useShareStore()

  share.openShareDialog(platform)
  await vi.waitFor(() => expect(cloud.conflictPrompt).not.toBeNull())
  cloud.resolveConflict('cancel')
  await vi.waitFor(() => expect(share.preparing).toBe(false))
  expect(cloud.conflictPrompt).toBeNull()
  expect(share.needsVersionChoice).toBe(true)
  expect(share.error).toContain('Choose which version to keep')

  share.retryAfterConflict(platform)
  await vi.waitFor(() => expect(cloud.conflictPrompt).not.toBeNull())
})
