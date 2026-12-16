import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase, User } from '@cirku/supabase-client'
import { resetSupabaseForTests, setSupabaseForTests } from '@/services/cloud/supabaseService'
import { resetStorageCleanupForTests } from '@/services/cloud/storageCleanupService'
import { CLOUD_SYNC_APP_DATA_PATH } from '@/services/cloud/cloudProjectsService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useProjectStore } from '@/stores/project'
import { useProjectFilesStore } from '@/stores/projectFiles'

type RpcResult = { data: unknown; error: null | { message: string } }

function fakeClient(rpcResults: RpcResult[], cloudDocument?: unknown) {
  const rpc = vi.fn(async (name: string) =>
    name === 'save_project_version'
      ? (rpcResults.shift() ?? { data: null, error: { message: 'none' } })
      : { data: 0, error: null },
  )
  const single = vi.fn(async () => ({ data: { document: cloudDocument }, error: null }))
  const invoke = vi.fn(async () => ({ data: { removed: 0 }, error: null }))
  const client = {
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
    functions: { invoke },
  } as unknown as CirkuSupabase
  return { client, rpc, invoke }
}

function saves(rpc: { mock: { calls: unknown[][] } }) {
  return rpc.mock.calls.filter((c) => c[0] === 'save_project_version')
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('cloud sync store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const auth = useAuthStore()
    auth.status = 'signed-in'
    auth.user = { id: 'user-1', email: 'me@example.com' } as User
  })

  afterEach(() => {
    resetSupabaseForTests()
    resetStorageCleanupForTests()
  })

  it('uploads models again and retries once when storage cleanup removed one', async () => {
    const { client, rpc, invoke } = fakeClient([
      { data: null, error: { message: 'asset_missing:user-1/abc.glb' } },
      { data: { status: 'ok', project_id: 'p1', version_id: 'v1', created_at: 'x' }, error: null },
    ])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/Room.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    useProjectStore().run('rename_project', { name: 'Room' })
    await useProjectFilesStore().saveProject(platform)
    await flush()
    cloud.resolveKeepPrompt(true)
    await vi.waitFor(() => expect(cloud.syncState).toBe('synced'))
    expect(saves(rpc)).toHaveLength(2)
    expect(cloud.syncError).toBeNull()
    // A sync may prune versions: ask the server to remove freed files (throttled).
    expect(invoke).toHaveBeenCalledWith('storage-cleanup', { method: 'POST' })
  })

  it('counts edits not yet in the cloud for the sign-out confirmation', async () => {
    const { client } = fakeClient([
      { data: { status: 'ok', project_id: 'p1', version_id: 'v1', created_at: 'x' }, error: null },
      { data: null, error: { message: 'Failed to fetch' } },
    ])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/Room.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    const files = useProjectFilesStore()
    const project = useProjectStore()

    project.run('rename_project', { name: 'Room' })
    expect(cloud.unsyncedChanges).toBe(0) // not kept in the cloud yet
    await files.saveProject(platform)
    await flush()
    cloud.resolveKeepPrompt(true)
    await vi.waitFor(() => expect(cloud.syncState).toBe('synced'))
    expect(cloud.unsyncedChanges).toBe(0)

    project.run('rename_project', { name: 'Room 2' })
    project.run('rename_project', { name: 'Room 3' })
    expect(cloud.unsyncedChanges).toBe(2) // unsaved edits
    await cloud.refreshStateForOpenProject(platform) // same project: keeps counting
    expect(cloud.unsyncedChanges).toBe(2)

    await files.saveProject(platform) // saved, but the cloud is unreachable
    await vi.waitFor(() => expect(cloud.syncState).toBe('offline'))
    expect(cloud.unsyncedChanges).toBe(2)
  })

  it('lists only my own projects in Open from cloud', async () => {
    const eq = vi.fn(() => ({ order: async () => ({ data: [], error: null }) }))
    const client = {
      rpc: vi.fn(async () => ({ data: 0, error: null })),
      from: () => ({ select: () => ({ eq }) }),
    } as unknown as CirkuSupabase
    setSupabaseForTests(client)
    const cloud = useCloudSyncStore()
    await cloud.refreshProjects(createMockPlatform())
    expect(eq).toHaveBeenCalledWith('owner_id', 'user-1')
    expect(cloud.projectsError).toBeNull()
  })

  it('asks once, then syncs every save and remembers the base version', async () => {
    const { client, rpc } = fakeClient([
      { data: { status: 'ok', project_id: 'p1', version_id: 'v1', created_at: 'x' }, error: null },
      { data: { status: 'ok', project_id: 'p1', version_id: 'v2', created_at: 'y' }, error: null },
    ])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/Room.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    const files = useProjectFilesStore()
    const project = useProjectStore()

    project.run('rename_project', { name: 'Room' })
    await files.saveProject(platform)
    await flush()
    expect(cloud.keepPrompt?.projectName).toBe('Room')
    cloud.resolveKeepPrompt(true)
    await vi.waitFor(() => expect(cloud.syncState).toBe('synced'))
    expect(rpc).toHaveBeenCalledWith(
      'save_project_version',
      expect.objectContaining({ p_title: 'Room', p_device_name: 'MOCK-PC' }),
    )

    project.run('rename_project', { name: 'Room 2' })
    await files.saveProject(platform)
    await vi.waitFor(() => expect(saves(rpc)).toHaveLength(2))
    expect(cloud.keepPrompt).toBeNull()
    expect(saves(rpc).at(-1)).toEqual([
      'save_project_version',
      expect.objectContaining({ p_base_version_id: 'v1', p_force: false }),
    ])
    const stored = JSON.parse((await platform.readAppDataTextFile(CLOUD_SYNC_APP_DATA_PATH))!)
    expect(Object.values(stored)[0]).toMatchObject({ keepInCloud: true, baseVersionId: 'v2' })
  })

  it('"Only on this PC" never uploads', async () => {
    const { client, rpc } = fakeClient([])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/A.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    await useProjectFilesStore().saveProject(platform)
    await flush()
    cloud.resolveKeepPrompt(false)
    await vi.waitFor(() => expect(cloud.syncState).toBe('local-only'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('on a conflict, "Keep mine" forces the save', async () => {
    const { client, rpc } = fakeClient([
      {
        data: {
          status: 'conflict',
          project_id: 'p1',
          current_version_id: 'v9',
          device_name: 'LAPTOP-2',
          created_at: '2026-12-16T10:00:00Z',
        },
        error: null,
      },
      { data: { status: 'ok', project_id: 'p1', version_id: 'v10', created_at: 'z' }, error: null },
    ])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/B.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    await cloud.updateEntry(platform, useProjectStore().project.id, { keepInCloud: true })
    await useProjectFilesStore().saveProject(platform)
    await vi.waitFor(() => expect(cloud.conflictPrompt?.deviceName).toBe('LAPTOP-2'))
    cloud.resolveConflict('keep-mine')
    await vi.waitFor(() => expect(cloud.syncState).toBe('synced'))
    expect(saves(rpc).at(-1)).toEqual([
      'save_project_version',
      expect.objectContaining({ p_force: true, p_base_version_id: 'v9' }),
    ])
  })

  it('goes offline and keeps the save for later', async () => {
    const rpc = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    setSupabaseForTests({ rpc } as unknown as CirkuSupabase)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/C.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    await cloud.updateEntry(platform, useProjectStore().project.id, { keepInCloud: true })
    await useProjectFilesStore().saveProject(platform)
    await vi.waitFor(() => expect(cloud.syncState).toBe('offline'))
  })

  it('does nothing when signed out', async () => {
    useAuthStore().status = 'signed-out'
    const { client, rpc } = fakeClient([])
    setSupabaseForTests(client)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/D.cirku' })
    const cloud = useCloudSyncStore()
    cloud.init(platform)
    await useProjectFilesStore().saveProject(platform)
    await flush()
    expect(cloud.keepPrompt).toBeNull()
    expect(rpc).not.toHaveBeenCalled()
  })
})
