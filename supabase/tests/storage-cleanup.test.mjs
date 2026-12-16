// Storage cleanup (ADR-039), against the LOCAL stack with the `storage-cleanup` Edge Function served.
// Files of deleted projects / versions / assets / custom parts are removed through the function, never
// while something of their owner still uses them, and nobody can make it remove another user's files.
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { anonClient, doc, env, newUser } from './helpers.mjs'

let a, b, anon
const uploadedBytes = new Map()

/** Test-only service client: plays the Edge Function's part for the "being removed" race. */
function serviceClient() {
  return createClient(env.API_URL, env.SECRET_KEY || env.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** Uploads a model the way the app does (file, then the "uploaded" asset row). */
async function uploadModel(user, label) {
  const bytes = new TextEncoder().encode(`glb ${label} ${crypto.randomUUID()}`)
  const name = `${user.id}/${createHash('sha256').update(bytes).digest('hex')}.glb`
  const { error } = await user.client.storage.from('models').upload(name, bytes, { upsert: true })
  if (error) throw error
  const { error: rowError } = await user.client.from('assets').insert({
    owner_id: user.id,
    kind: 'model',
    storage_path: `models/${name}`,
    size_bytes: bytes.byteLength,
  })
  if (rowError) throw rowError
  uploadedBytes.set(name, bytes)
  return name
}

function docWithModels(names, base = doc('Room')) {
  return { ...base, scene: { models: names.map((n) => ({ glbBase64: `cirku-asset:models/${n}` })) } }
}

async function save(user, d, baseVersionId) {
  return user.client.rpc('save_project_version', {
    p_local_id: d.id,
    p_title: d.name,
    p_document: d,
    p_device_name: 'TEST-PC',
    p_base_version_id: baseVersionId,
  })
}

async function saveOk(user, d, baseVersionId) {
  const { data, error } = await save(user, d, baseVersionId)
  if (error) throw error
  expect(data.status).toBe('ok')
  return data
}

async function cleanup(user) {
  const { data, error } = await user.client.functions.invoke('storage-cleanup', { method: 'POST' })
  if (error) throw error
  return data
}

async function exists(user, bucket, name) {
  const slash = name.lastIndexOf('/')
  const { data, error } = await user.client.storage
    .from(bucket)
    .list(name.slice(0, slash), { search: name.slice(slash + 1) })
  if (error) throw error
  return (data ?? []).some((o) => o.name === name.slice(slash + 1))
}

async function used(user) {
  const { data, error } = await user.client.rpc('storage_used')
  if (error) throw error
  return Number(data)
}

beforeAll(async () => {
  a = await newUser('sa')
  b = await newUser('sb')
  anon = anonClient()
})

describe('storage cleanup', () => {
  it('deleting a project removes its models and thumbnail; storage used drops at once', async () => {
    const user = await newUser('sc')
    const model = await uploadModel(user, 'project')
    const saved = await saveOk(user, docWithModels([model]))
    const thumb = `${user.id}/${saved.project_id}.png`
    const { error: thumbError } = await user.client.storage
      .from('thumbnails')
      .upload(thumb, new Uint8Array([137, 80, 78, 71]), { contentType: 'image/png' })
    expect(thumbError).toBeNull()
    expect(await used(user)).toBeGreaterThan(0)

    await user.client.from('projects').delete().eq('id', saved.project_id)
    expect(await used(user)).toBe(0) // queued files no longer count, before any cleanup ran

    const result = await cleanup(user)
    expect(result.removed).toBeGreaterThanOrEqual(2)
    expect(await exists(user, 'models', model)).toBe(false)
    expect(await exists(user, 'thumbnails', thumb)).toBe(false)
    const { data: assetRows } = await user.client.from('assets').select('id')
    expect(assetRows).toEqual([]) // the "uploaded" marker goes with the file
    expect(await used(user)).toBe(0)
  })

  it('keeps a model that another project or a kept version still uses', async () => {
    const shared = await uploadModel(a, 'shared')
    const p1 = await saveOk(a, docWithModels([shared], doc('One')))
    const p2 = await saveOk(a, docWithModels([shared], doc('Two')))
    await a.client.from('projects').delete().eq('id', p1.project_id)
    await cleanup(a)
    expect(await exists(a, 'models', shared)).toBe(true)

    // Version 1 uses old + shared, version 2 only shared: deleting version 1 frees only "old".
    const old = await uploadModel(a, 'old')
    const d = docWithModels([old, shared], doc('Three'))
    const v1 = await saveOk(a, d)
    await saveOk(a, docWithModels([shared], { ...d }), v1.version_id)
    await a.client.from('project_versions').delete().eq('id', v1.version_id)
    await cleanup(a)
    expect(await exists(a, 'models', old)).toBe(false)
    expect(await exists(a, 'models', shared)).toBe(true)

    await a.client.from('projects').delete().in('id', [p2.project_id, v1.project_id])
    await cleanup(a)
    expect(await exists(a, 'models', shared)).toBe(false)
  })

  it('removes the file of a deleted custom part', async () => {
    const name = `${a.id}/custom_cleanup_part.cirkupart`
    const { error: rowError } = await a.client.from('custom_parts').insert({
      owner_id: a.id,
      part_id: 'custom_cleanup_part',
      name: 'Cleanup part',
      visibility: 'private',
      storage_path: `parts/${name}`,
    })
    expect(rowError).toBeNull()
    await a.client.storage.from('parts').upload(name, new Uint8Array([80, 75, 3, 4]))
    expect(await exists(a, 'parts', name)).toBe(true)
    await a.client.from('custom_parts').delete().eq('part_id', 'custom_cleanup_part')
    await cleanup(a)
    expect(await exists(a, 'parts', name)).toBe(false)
  })

  it('another user cannot make the cleanup remove my files', async () => {
    const model = await uploadModel(a, 'victim')
    const saved = await saveOk(a, docWithModels([model], doc('Victim')))
    await a.client.from('projects').delete().eq('id', saved.project_id) // queued, not cleaned yet

    const byB = await cleanup(b)
    expect(byB.removed).toBe(0)
    expect(await exists(a, 'models', model)).toBe(true)

    const { error: anonCall } = await anon.functions.invoke('storage-cleanup', { method: 'POST' })
    expect(anonCall).not.toBeNull() // 401
    expect(await exists(a, 'models', model)).toBe(true)

    for (const [fn, args] of [
      ['storage_cleanup_claim', { p_owner: a.id }],
      ['storage_cleanup_finish', { p_done: [1, 2, 3] }],
      ['storage_cleanup_enqueue_orphans', { p_owner: a.id, p_grace: '0 seconds' }],
      ['enqueue_storage_cleanup', { p_bucket: 'models', p_name: model, p_reason: 'x' }],
      ['storage_object_is_referenced', { p_bucket: 'models', p_name: model }],
      ['share_owner', { p_slug: 'abcdefghijkl' }],
    ]) {
      const { error } = await b.client.rpc(fn, args)
      expect(error, fn).not.toBeNull()
    }
    const { error: readQueue } = await b.client.from('storage_cleanup_queue').select('id')
    expect(readQueue).not.toBeNull()
    const { error: writeQueue } = await b.client
      .from('storage_cleanup_queue')
      .insert({ bucket_id: 'models', name: model, owner_id: a.id, reason: 'x' })
    expect(writeQueue).not.toBeNull()

    // B cannot delete A's rows either (RLS), so cannot queue A's files.
    const keep = await uploadModel(a, 'keep')
    const kept = await saveOk(a, docWithModels([keep], doc('Keep')))
    await b.client.from('projects').delete().eq('id', kept.project_id)
    await b.client.from('assets').delete().eq('storage_path', `models/${keep}`)
    await cleanup(a)
    expect(await exists(a, 'models', keep)).toBe(true)

    await cleanup(a)
    expect(await exists(a, 'models', model)).toBe(false)
  })

  it("a save cannot refer to another user's file or to a missing file", async () => {
    const model = await uploadModel(a, 'not-yours')
    const { error: foreign } = await save(b, docWithModels([model]))
    expect(foreign?.code).toBe('42501')
    const { error: missing } = await save(a, docWithModels([`${a.id}/${'0'.repeat(64)}.glb`]))
    expect(missing?.message).toMatch(/^asset_missing:/)
  })

  it('a file being removed cannot be used by a save; the app uploads it again', async () => {
    const service = serviceClient()
    const model = await uploadModel(a, 'race')
    const first = await saveOk(a, docWithModels([model], doc('Race 1')))
    await a.client.from('projects').delete().eq('id', first.project_id)
    const { data: claimed, error: claimError } = await service.rpc('storage_cleanup_claim', {
      p_owner: a.id,
    })
    expect(claimError).toBeNull()
    const row = claimed.find((c) => c.object_name === model)
    expect(row).toBeTruthy()

    // The asset row still says "uploaded", but the save refuses the claimed file.
    const d = docWithModels([model], doc('Race 2'))
    const { error } = await save(a, d)
    expect(error?.message).toBe(`asset_missing:${model}`)

    await service.storage.from('models').remove([model])
    const { error: finishError } = await service.rpc('storage_cleanup_finish', {
      p_done: [row.queue_id],
    })
    expect(finishError).toBeNull()

    // The app's retry (AssetMissingError -> forceUpload): the same file again, then the save works.
    const { error: again } = await a.client.storage
      .from('models')
      .upload(model, uploadedBytes.get(model), { upsert: true })
    expect(again).toBeNull()
    await saveOk(a, d)
    await cleanup(a)
    expect(await exists(a, 'models', model)).toBe(true)
  })

  it('a queued file that is used again is not removed', async () => {
    const model = await uploadModel(a, 'reused')
    const p = await saveOk(a, docWithModels([model], doc('Reused')))
    await a.client.from('projects').delete().eq('id', p.project_id) // queued
    await saveOk(a, docWithModels([model], doc('Reused again'))) // used again before cleanup
    await cleanup(a)
    expect(await exists(a, 'models', model)).toBe(true)
  })

  it('uploads nothing refers to are removed only after a grace period', async () => {
    const lone = `${a.id}/${'f'.repeat(64)}.glb`
    await a.client.storage.from('models').upload(lone, new Uint8Array([1, 2, 3]), { upsert: true })
    await cleanup(a) // default grace: 1 day
    expect(await exists(a, 'models', lone)).toBe(true)

    const { error } = await serviceClient().rpc('storage_cleanup_enqueue_orphans', {
      p_owner: a.id,
      p_grace: '0 seconds',
    })
    expect(error).toBeNull()
    await cleanup(a)
    expect(await exists(a, 'models', lone)).toBe(false)
  })
})
