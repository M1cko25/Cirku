import { describe, expect, it } from 'vitest'
import { createEmptyProject, IDENTITY_TRANSFORM, type ProjectDocument } from '@cirku/project-format'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import {
  bytesToBase64,
  collectAssetRefs,
  fromCloudDocument,
  isAssetRef,
  parseAssetRef,
  toCloudDocument,
} from './cloudDocument'
import { CloudLimitError } from './cloudLimits'

function fakeStorageClient() {
  const objects = new Map<string, Uint8Array>()
  const rows: { storage_path: string }[] = []
  let uploads = 0
  const client = {
    from: () => ({
      select: () => ({
        eq: (_col: string, value: string) => ({
          maybeSingle: async () => ({
            data: rows.find((r) => r.storage_path === value) ?? null,
            error: null,
          }),
        }),
      }),
      insert: async (row: { storage_path: string }) => {
        rows.push(row)
        return { error: null }
      },
    }),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          uploads++
          objects.set(`${bucket}/${path}`, bytes)
          return { error: null }
        },
        download: async (path: string) => {
          const bytes = objects.get(`${bucket}/${path}`)
          return bytes
            ? { data: new Blob([bytes as BlobPart]), error: null }
            : { data: null, error: {} }
        },
      }),
    },
  } as unknown as CirkuSupabase
  return { client, objects, rows, uploads: () => uploads }
}

function projectWithModel(glb: Uint8Array | string): ProjectDocument {
  const doc = createEmptyProject({
    id: crypto.randomUUID(),
    name: 'Room',
    now: new Date().toISOString(),
  })
  doc.scene.models = [
    {
      id: 'm1',
      name: 'Kitchen',
      sourceFileName: 'kitchen.glb',
      sourceFormat: 'glb',
      unitScale: 'm',
      glbBase64: typeof glb === 'string' ? glb : bytesToBase64(glb),
      transform: IDENTITY_TRANSFORM,
      orientationDeg: [0, 0, 0],
      locked: true,
      visible: true,
      role: 'room',
      sizeM: [1, 1, 1],
      triangleCount: 12,
    },
  ] as ProjectDocument['scene']['models']
  doc.customParts = [{ partId: 'my_part', cirkupartBase64: bytesToBase64(new Uint8Array([9, 9])) }]
  return doc
}

describe('cloud documents', () => {
  it('moves binaries to Storage refs and restores them', async () => {
    const { client, objects, uploads } = fakeStorageClient()
    const glb = new Uint8Array([1, 2, 3, 4, 5])
    const local = projectWithModel(glb)
    const cloud = await toCloudDocument(createMockPlatform(), client, local, 'user-1', null)

    const ref = cloud.scene.models![0]!.glbBase64
    expect(isAssetRef(ref)).toBe(true)
    expect(parseAssetRef(ref)).toEqual({
      bucket: 'models',
      path: expect.stringMatching(/^user-1\/[0-9a-f]{64}\.glb$/),
    })
    expect(isAssetRef(cloud.customParts![0]!.cirkupartBase64)).toBe(true)
    expect(collectAssetRefs(cloud)).toHaveLength(2)
    expect(objects.size).toBe(2)
    // The local document is untouched.
    expect(local.scene.models![0]!.glbBase64).toBe(bytesToBase64(glb))

    // Same content again: no second upload.
    await toCloudDocument(createMockPlatform(), client, local, 'user-1', null)
    expect(uploads()).toBe(2)
    // After storage cleanup removed a file (AssetMissingError), forceUpload sends it again.
    await toCloudDocument(createMockPlatform(), client, local, 'user-1', null, {
      forceUpload: true,
    })
    expect(uploads()).toBe(4)

    const restored = (await fromCloudDocument(client, cloud)) as ProjectDocument
    expect(restored.scene.models![0]!.glbBase64).toBe(bytesToBase64(glb))
    expect(restored.customParts![0]!.cirkupartBase64).toBe(local.customParts![0]!.cirkupartBase64)
  })

  it('refuses a model above the size cap with a clear message', async () => {
    const { client } = fakeStorageClient()
    const big = 'A'.repeat(Math.ceil(((50 * 1024 * 1024 + 3) * 4) / 3))
    await expect(
      toCloudDocument(createMockPlatform(), client, projectWithModel(big), 'user-1', null),
    ).rejects.toThrow(CloudLimitError)
    await expect(
      toCloudDocument(createMockPlatform(), client, projectWithModel(big), 'user-1', null),
    ).rejects.toThrow('This model is too big to upload (max 50 MB)')
  })
})
