import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CirkuSupabase, SupabaseEnv } from '@cirku/supabase-client'
import type { CustomPartPackage } from '@cirku/parts/custom'
import {
  partChangedSinceUpload,
  partStoragePath,
  uploadCustomPart,
} from '@/services/cloud/cloudPartsService'
import { sha256Hex } from '@/services/cloud/cloudDocument'

// The package bytes are its updatedAt text, so tests control the content hash.
vi.mock('@cirku/parts/custom', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  writeCirkuPart: (pkg: CustomPartPackage) => new TextEncoder().encode(pkg.meta.updatedAt),
}))

const env: SupabaseEnv = { url: 'http://cloud.test', publishableKey: 'pk' }
const pkg = {
  manifest: { id: 'custom_x', name: 'X' },
  meta: { origin: 'user', verified: false, createdAt: 't0', updatedAt: 't2' },
} as unknown as CustomPartPackage

let calls: string[]
let rowError: { message: string } | null
let existingPath: string | null
let uploadStatus: number

class FakeXhr {
  status = 0
  responseText = ''
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  private url = ''
  open(_method: string, url: string) {
    this.url = url
  }
  setRequestHeader() {}
  send() {
    calls.push(`upload ${this.url.replace('http://cloud.test/storage/v1/object/', '')}`)
    this.status = uploadStatus
    queueMicrotask(() => this.onload?.())
  }
}

function fakeClient(): CirkuSupabase {
  const select = {
    eq: () => select,
    maybeSingle: async () => ({
      data: existingPath ? { storage_path: existingPath } : null,
      error: null,
    }),
  }
  return {
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    from: () => ({
      select: () => select,
      upsert: async (row: { storage_path: string; content_sha256: string }) => {
        calls.push(`row ${row.storage_path} ${row.content_sha256}`)
        return { error: rowError }
      },
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          calls.push(`remove ${paths.join(',')}`)
          return { error: null }
        },
      }),
    },
    rpc: async () => ({ data: true, error: null }),
  } as unknown as CirkuSupabase
}

beforeEach(() => {
  calls = []
  rowError = null
  existingPath = null
  uploadStatus = 200
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
})

afterEach(() => vi.unstubAllGlobals())

describe('uploadCustomPart', () => {
  it('uploads the file under its content hash first, then points the row at it', async () => {
    const hash = await sha256Hex(new TextEncoder().encode('t2'))
    const result = await uploadCustomPart(fakeClient(), env, 'u1', pkg, 'public', () => {})
    expect(result).toEqual({ version: 't2', contentSha256: hash })
    expect(calls).toEqual([
      `upload parts/u1/custom_x/${hash}.cirkupart`,
      `row parts/u1/custom_x/${hash}.cirkupart ${hash}`,
    ])
    expect(partStoragePath('u1', 'custom_x', hash)).toBe(`u1/custom_x/${hash}.cirkupart`)
  })

  it('removes the new file again when the row is refused, keeping the old version', async () => {
    existingPath = 'parts/u1/custom_x.cirkupart'
    rowError = {
      message: "limit:part_uploads_per_day:You've uploaded many parts today, try again tomorrow.",
    }
    await expect(
      uploadCustomPart(fakeClient(), env, 'u1', pkg, 'public', () => {}),
    ).rejects.toThrow("You've uploaded many parts today")
    const hash = await sha256Hex(new TextEncoder().encode('t2'))
    expect(calls.at(-1)).toBe(`remove u1/custom_x/${hash}.cirkupart`)
  })

  it('keeps the file when the row already pointed at it', async () => {
    const hash = await sha256Hex(new TextEncoder().encode('t2'))
    existingPath = `parts/u1/custom_x/${hash}.cirkupart`
    rowError = { message: 'This part is being removed from the cloud. Try again in a moment.' }
    await expect(
      uploadCustomPart(fakeClient(), env, 'u1', pkg, 'public', () => {}),
    ).rejects.toThrow('Try again')
    expect(calls.some((c) => c.startsWith('remove'))).toBe(false)
  })

  it('writes no row when the upload fails', async () => {
    uploadStatus = 500
    await expect(
      uploadCustomPart(fakeClient(), env, 'u1', pkg, 'public', () => {}),
    ).rejects.toThrow('Upload failed (500).')
    expect(calls.some((c) => c.startsWith('row'))).toBe(false)
  })
})

describe('partChangedSinceUpload', () => {
  it('compares content hashes', () => {
    const local = { contentSha256: 'a'.repeat(64), version: 't2' }
    expect(partChangedSinceUpload({ contentSha256: 'a'.repeat(64), version: 't1' }, local)).toBe(
      false,
    )
    expect(partChangedSinceUpload({ contentSha256: 'b'.repeat(64), version: 't2' }, local)).toBe(
      true,
    )
  })

  it('falls back to the package version for uploads without a hash', () => {
    const local = { contentSha256: 'a'.repeat(64), version: 't2' }
    expect(partChangedSinceUpload({ contentSha256: null, version: 't2' }, local)).toBe(false)
    expect(partChangedSinceUpload({ contentSha256: null, version: 't1' }, local)).toBe(true)
  })
})
