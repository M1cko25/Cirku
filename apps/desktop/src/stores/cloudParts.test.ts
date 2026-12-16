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
  listMyCloudParts: vi.fn(async (): Promise<unknown[]> => []),
  // The local package's content hash is "hash-" + its updatedAt.
  packagePartForUpload: vi.fn(async (pkg: { meta: { updatedAt: string } }) => ({
    bytes: new Uint8Array(),
    contentSha256: `hash-${pkg.meta.updatedAt}`,
  })),
}))
const cleanup = vi.hoisted(() => ({ requestStorageCleanup: vi.fn(async () => {}) }))

vi.mock('@/services/cloud/storageCleanupService', () => cleanup)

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
    pkg: { manifest: { id: 'custom_x', name: 'X' }, meta: { createdAt: 't0', updatedAt: 't2' } },
    source: 'local',
  } as never)
  for (const fn of Object.values(service)) fn.mockClear()
  service.uploadCustomPart.mockReset()
  service.uploadCustomPart.mockResolvedValue({ version: 't2', contentSha256: 'hash-t2' })
  service.listMyCloudParts.mockResolvedValue([])
  cleanup.requestStorageCleanup.mockClear()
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
    return { version: 't2', contentSha256: 'hash-t2' }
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

function cloudRow(contentSha256: string | null, version: string) {
  return {
    id: 'r1',
    partId: 'custom_x',
    visibility: 'public',
    sizeBytes: 1,
    updatedAt: '',
    version,
    contentSha256,
  }
}

it('marks a part Changed when the local package differs from the uploaded one', async () => {
  const store = useCloudPartsStore()
  service.listMyCloudParts.mockResolvedValue([cloudRow('hash-t2', 't2')])
  await store.refresh(createMockPlatform())
  await vi.waitFor(() => expect(store.changed.custom_x).toBe(false))
  expect(store.isChanged('custom_x')).toBe(false)

  service.listMyCloudParts.mockResolvedValue([cloudRow('hash-t1', 't1')])
  await store.refresh(createMockPlatform())
  await vi.waitFor(() => expect(store.isChanged('custom_x')).toBe(true))
})

it('uses the package version for parts uploaded before hashes were stored', async () => {
  const store = useCloudPartsStore()
  service.listMyCloudParts.mockResolvedValue([cloudRow(null, 't1')])
  await store.refresh(createMockPlatform())
  await vi.waitFor(() => expect(store.isChanged('custom_x')).toBe(true))
})

it('Upload new version keeps the visibility, clears Changed and cleans up the old file', async () => {
  const platform = createMockPlatform()
  const store = useCloudPartsStore()
  service.listMyCloudParts.mockResolvedValue([cloudRow('hash-t1', 't1')])
  await store.refresh(platform)
  await vi.waitFor(() => expect(store.isChanged('custom_x')).toBe(true))

  await store.uploadNewVersion(platform, 'custom_x')
  expect(service.uploadCustomPart).toHaveBeenCalledTimes(1)
  expect(service.uploadCustomPart.mock.calls[0]![4]).toBe('public')
  expect(store.visibilityOf('custom_x')).toBe('public')
  await vi.waitFor(() => expect(store.isChanged('custom_x')).toBe(false))
  expect(cleanup.requestStorageCleanup).toHaveBeenCalledWith({}, { force: true })
  expect(store.progress.custom_x).toBeUndefined()
})

it('a failed new version keeps the badge and shows the message', async () => {
  const platform = createMockPlatform()
  const store = useCloudPartsStore()
  service.listMyCloudParts.mockResolvedValue([cloudRow('hash-t1', 't1')])
  await store.refresh(platform)
  service.uploadCustomPart.mockRejectedValue(new Error("You've uploaded many parts today."))
  await store.uploadNewVersion(platform, 'custom_x')
  expect(store.error).toMatch(/many parts today/)
  await vi.waitFor(() => expect(store.isChanged('custom_x')).toBe(true))
  expect(cleanup.requestStorageCleanup).not.toHaveBeenCalled()
})

it('Only me parts never show Changed', async () => {
  const store = useCloudPartsStore()
  expect(store.isChanged('custom_x')).toBe(false)
})
