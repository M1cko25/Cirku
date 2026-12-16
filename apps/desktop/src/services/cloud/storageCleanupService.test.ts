import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CirkuSupabase } from '@cirku/supabase-client'
import {
  requestStorageCleanup,
  resetStorageCleanupForTests,
  STORAGE_CLEANUP_INTERVAL_MS,
} from './storageCleanupService'

function fakeClient(result: { error: unknown } = { error: null }) {
  const invoke = vi.fn(async () => ({ data: { removed: 1 }, ...result }))
  return { client: { functions: { invoke } } as unknown as CirkuSupabase, invoke }
}

describe('requestStorageCleanup', () => {
  afterEach(() => resetStorageCleanupForTests())

  it('calls the storage-cleanup function', async () => {
    const { client, invoke } = fakeClient()
    expect(await requestStorageCleanup(client, { now: 0 })).toBe(true)
    expect(invoke).toHaveBeenCalledWith('storage-cleanup', { method: 'POST' })
  })

  it('runs unforced requests at most every 10 minutes; deletes force one', async () => {
    const { client, invoke } = fakeClient()
    await requestStorageCleanup(client, { now: 0 })
    expect(await requestStorageCleanup(client, { now: 1000 })).toBe(false)
    expect(invoke).toHaveBeenCalledTimes(1)
    await requestStorageCleanup(client, { now: 2000, force: true })
    expect(invoke).toHaveBeenCalledTimes(2)
    await requestStorageCleanup(client, { now: 2000 + STORAGE_CLEANUP_INTERVAL_MS })
    expect(invoke).toHaveBeenCalledTimes(3)
  })

  it('is best effort: errors are not thrown', async () => {
    const { client } = fakeClient({ error: new Error('offline') })
    expect(await requestStorageCleanup(client, { now: 0 })).toBe(false)
    const throwing = {
      functions: {
        invoke: async () => {
          throw new Error('Failed to fetch')
        },
      },
    } as unknown as CirkuSupabase
    expect(await requestStorageCleanup(throwing, { now: 0, force: true })).toBe(false)
  })
})
