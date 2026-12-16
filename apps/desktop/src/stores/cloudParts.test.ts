import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase, User } from '@cirku/supabase-client'
import { resetSupabaseForTests, setSupabaseForTests } from '@/services/cloud/supabaseService'
import { useAuthStore } from '@/stores/auth'
import { useCloudPartsStore } from '@/stores/cloudParts'
import { useCustomPartsStore } from '@/stores/customParts'

const service = vi.hoisted(() => ({
  uploadCustomPart: vi.fn(),
  setCloudPartVisibility: vi.fn(),
  removeCloudPart: vi.fn(),
  listMyCloudParts: vi.fn(async () => []),
}))

vi.mock('@/services/cloud/cloudPartsService', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...service,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  auth.status = 'signed-in'
  auth.user = { id: 'u1' } as User
  setSupabaseForTests({} as CirkuSupabase)
  vi.spyOn(useCustomPartsStore(), 'get').mockReturnValue({
    pkg: { manifest: { id: 'custom_x', name: 'X' } },
    source: 'local',
  } as never)
  for (const fn of Object.values(service)) fn.mockClear()
})

afterEach(() => resetSupabaseForTests())

it('uploads on the first cloud visibility, then only changes visibility, then removes', async () => {
  const platform = createMockPlatform()
  const store = useCloudPartsStore()
  expect(store.visibilityOf('custom_x')).toBe('only-me')

  service.uploadCustomPart.mockImplementation(async (...args: unknown[]) => {
    const onProgress = args[5] as (f: number) => void
    onProgress(0.5)
    expect(store.progress.custom_x).toBe(0.5)
  })
  await store.setVisibility(platform, 'custom_x', 'unlisted')
  expect(service.uploadCustomPart).toHaveBeenCalledTimes(1)
  expect(store.visibilityOf('custom_x')).toBe('unlisted')
  expect(store.progress.custom_x).toBeUndefined()

  await store.setVisibility(platform, 'custom_x', 'public')
  expect(service.setCloudPartVisibility).toHaveBeenCalledWith({}, 'u1', 'custom_x', 'public')
  expect(service.uploadCustomPart).toHaveBeenCalledTimes(1)

  await store.setVisibility(platform, 'custom_x', 'only-me')
  expect(service.removeCloudPart).toHaveBeenCalledWith({}, 'u1', 'custom_x')
  expect(store.visibilityOf('custom_x')).toBe('only-me')
})

it('shows the size-limit message and keeps Only me', async () => {
  service.uploadCustomPart.mockRejectedValue(
    new Error('This custom part is too big to upload (max 20 MB): X.'),
  )
  const store = useCloudPartsStore()
  await store.setVisibility(createMockPlatform(), 'custom_x', 'private')
  expect(store.error).toMatch(/too big to upload/)
  expect(store.visibilityOf('custom_x')).toBe('only-me')
})

it('asks to sign in first when signed out', async () => {
  const auth = useAuthStore()
  auth.status = 'signed-out'
  const store = useCloudPartsStore()
  await store.setVisibility(createMockPlatform(), 'custom_x', 'public')
  expect(auth.signInOpen).toBe(true)
  expect(service.uploadCustomPart).not.toHaveBeenCalled()
})
