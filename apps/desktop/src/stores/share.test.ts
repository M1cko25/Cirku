import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { BLINK_ATMEGA328P_HEX } from '@cirku/emulators'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase, User } from '@cirku/supabase-client'
import { resetSupabaseForTests, setSupabaseForTests } from '@/services/cloud/supabaseService'
import { firmwareForProject, type SharedFirmware } from '@/services/cloud/shareFirmware'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useCompilerStore } from '@/stores/compiler'
import { useProjectFilesStore } from '@/stores/projectFiles'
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

describe('compiled code for the shared page (ADR-113)', () => {
  function setup(compileOk: boolean) {
    const calls: { name: string; args: Record<string, unknown> }[] = []
    let version = 0
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      return name === 'save_project_version'
        ? {
            data: {
              status: 'ok',
              project_id: 'p1',
              version_id: `v${++version}`,
              created_at: '2026-12-24T10:00:00Z',
            },
            error: null,
          }
        : { data: null, error: null }
    })
    const link = {
      select: () => link,
      eq: () => link,
      is: () => link,
      order: () => link,
      limit: () => link,
      maybeSingle: async () => ({ data: { slug: 'abcdefghjk', revoked_at: null }, error: null }),
    }
    setSupabaseForTests({ rpc, from: () => link } as unknown as CirkuSupabase)
    const platform = createMockPlatform({ saveFileDialog: async () => '/Docs/S.cirku' })
    platform.compileSketch = vi.fn(async () => ({
      success: compileOk,
      cached: false,
      durationMs: 1,
      hex: compileOk ? BLINK_ATMEGA328P_HEX : null,
      sizeBytes: 10,
      diagnostics: [],
      stdout: '',
      stderr: '',
    }))
    useCloudSyncStore().init(platform)
    const share = useShareStore()
    share.init(platform)
    useProjectStore().run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno',
      position: [0, 0, 0],
    })
    const firmwareCalls = () => calls.filter((c) => c.name === 'save_project_firmware')
    return { platform, share, firmwareCalls }
  }

  it('compiles on Share, sends it once, and sends it again after a later save', async () => {
    const { platform, share, firmwareCalls } = setup(true)
    share.openShareDialog(platform)
    await vi.waitFor(() => expect(share.slug).toBe('abcdefghjk'))
    expect(share.runProblem).toBeNull()
    expect(firmwareCalls()).toHaveLength(1)
    const board = useCompilerStore().arduinoBoards[0]!
    const sent = firmwareCalls()[0]!.args.p_boards as SharedFirmware
    expect(firmwareForProject(useProjectStore().project, sent)?.get(board.id)).toBe(
      BLINK_ATMEGA328P_HEX,
    )

    // Reopened without changes: nothing to send.
    share.openShareDialog(platform)
    await vi.waitFor(() => expect(share.preparing).toBe(false))
    expect(firmwareCalls()).toHaveLength(1)

    // New code, compiled by Run, then saved.
    const compiler = useCompilerStore()
    compiler.updateBoardSource(board, 'void setup() {} void loop() { delay(1); }')
    await compiler.compileBoard(platform, board.id)
    await useProjectFilesStore().saveProject(platform)
    await vi.waitFor(() => expect(firmwareCalls()).toHaveLength(2))
  })

  it('still makes the link when the code does not compile, and says why it cannot run', async () => {
    const { platform, share, firmwareCalls } = setup(false)
    share.openShareDialog(platform)
    await vi.waitFor(() => expect(share.slug).toBe('abcdefghjk'))
    expect(share.error).toBeNull()
    expect(share.runProblem).toContain('does not compile')
    expect(firmwareCalls()[0]!.args.p_boards).toEqual({})
  })
})
