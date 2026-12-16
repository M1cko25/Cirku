// Updating an uploaded custom part (ADR-040), against the LOCAL stack with `storage-cleanup` and
// `share` served. A new version gets its own content-hashed file; the old file goes only once no
// row refers to it; projects and share links keep the copy they embed; nobody else can interfere.
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { anonClient, doc, env, newUser } from './helpers.mjs'

let a, b, anon

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const pkgBytes = (label) => new TextEncoder().encode(`PK cirkupart ${label} ${crypto.randomUUID()}`)

/** The app's order (ADR-040): the file under its hash first, then the row points at it. */
async function uploadFile(user, partId, bytes) {
  const hash = sha(bytes)
  const path = `${user.id}/${partId}/${hash}.cirkupart`
  const { error } = await user.client.storage.from('parts').upload(path, bytes, { upsert: true })
  if (error) throw error
  return { path, hash, size: bytes.byteLength }
}

async function pointRow(user, partId, file, visibility = 'unlisted') {
  const { data, error } = await user.client
    .from('custom_parts')
    .upsert(
      {
        owner_id: user.id,
        part_id: partId,
        name: partId,
        visibility,
        source: 'user',
        storage_path: `parts/${file.path}`,
        content_sha256: file.hash,
        size_bytes: file.size,
      },
      { onConflict: 'owner_id,part_id' },
    )
    .select('id')
    .single()
  if (error) throw error
  return data.id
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

/** A project that embeds the part's package the way the app syncs it (a `models` file + ref). */
async function projectEmbedding(user, bytes) {
  const name = `${user.id}/${sha(bytes)}.cirkupart`
  const { error } = await user.client.storage.from('models').upload(name, bytes, { upsert: true })
  if (error) throw error
  const d = doc('Uses my part', {
    customParts: [{ partId: 'custom_sensor', cirkupartBase64: `cirku-asset:models/${name}` }],
  })
  const { data, error: saveError } = await user.client.rpc('save_project_version', {
    p_local_id: d.id,
    p_title: d.name,
    p_document: d,
    p_device_name: 'TEST-PC',
  })
  if (saveError) throw saveError
  expect(data.status).toBe('ok')
  return { projectId: data.project_id, modelName: name }
}

async function openShare(slug) {
  const res = await fetch(`${env.API_URL}/functions/v1/share?slug=${slug}`, {
    headers: { apikey: env.PUBLISHABLE_KEY },
  })
  expect(res.status).toBe(200)
  return res.json()
}

beforeAll(async () => {
  a = await newUser('ra')
  b = await newUser('rb')
  anon = anonClient()
})

describe('uploading a new version of a custom part', () => {
  it('replaces the cloud copy; the old file goes only after the row moved; projects and share links keep theirs', async () => {
    const v1Bytes = pkgBytes('v1')
    const v1 = await uploadFile(a, 'custom_sensor', v1Bytes)
    const id = await pointRow(a, 'custom_sensor', v1)

    // A project embeds v1 and is shared.
    const project = await projectEmbedding(a, v1Bytes)
    const { data: link, error: linkError } = await a.client.functions.invoke('share', {
      body: { projectId: project.projectId },
    })
    if (linkError) throw linkError

    // New version: the file first. Until the row moves, v1 stays the part and nothing is removed.
    const v2 = await uploadFile(a, 'custom_sensor', pkgBytes('v2 edited'))
    await cleanup(a)
    expect(await exists(a, 'parts', v1.path)).toBe(true)
    expect(await exists(a, 'parts', v2.path)).toBe(true)
    const usedBefore = await used(a)

    await pointRow(a, 'custom_sensor', v2)
    // The old file stops counting at once.
    expect(await used(a)).toBe(usedBefore - v1.size)

    // Anyone with the part's link gets the new version.
    const { data: shared } = await anon.rpc('get_shared_part', { p_id: id })
    expect(shared).toMatchObject({ storage_path: `parts/${v2.path}`, content_sha256: v2.hash })
    const { data: file } = await anon.storage.from('parts').download(v2.path)
    expect(file).not.toBeNull()

    await cleanup(a)
    expect(await exists(a, 'parts', v1.path)).toBe(false)
    expect(await exists(a, 'parts', v2.path)).toBe(true)

    // The project's own copy of v1 is untouched, also through its share link.
    expect(await exists(a, 'models', project.modelName)).toBe(true)
    const share = await openShare(link.slug)
    const ref = `cirku-asset:models/${project.modelName}`
    expect(share.document.customParts[0].cirkupartBase64).toBe(ref)
    const res = await fetch(`${env.API_URL}${share.signed_paths[ref]}`)
    expect(res.status).toBe(200)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(v1Bytes)
  })

  it('going back to a version whose file is queued keeps that file', async () => {
    const v1Bytes = pkgBytes('back v1')
    const v1 = await uploadFile(a, 'custom_back', v1Bytes)
    await pointRow(a, 'custom_back', v1)
    const v2 = await uploadFile(a, 'custom_back', pkgBytes('back v2'))
    await pointRow(a, 'custom_back', v2) // v1 queued
    await uploadFile(a, 'custom_back', v1Bytes)
    await pointRow(a, 'custom_back', v1) // v1 used again, v2 queued
    await cleanup(a)
    expect(await exists(a, 'parts', v1.path)).toBe(true)
    expect(await exists(a, 'parts', v2.path)).toBe(false)
  })

  it('parts uploaded before hashes (old path) are cleaned up after their first new version', async () => {
    const oldPath = `${a.id}/custom_legacy.cirkupart`
    const bytes = pkgBytes('legacy')
    const { error } = await a.client.storage.from('parts').upload(oldPath, bytes)
    if (error) throw error
    const { error: rowError } = await a.client.from('custom_parts').insert({
      owner_id: a.id,
      part_id: 'custom_legacy',
      name: 'legacy',
      visibility: 'private',
      source: 'user',
      storage_path: `parts/${oldPath}`,
      size_bytes: bytes.byteLength,
    })
    if (rowError) throw rowError
    const v2 = await uploadFile(a, 'custom_legacy', pkgBytes('legacy v2'))
    await pointRow(a, 'custom_legacy', v2, 'private')
    await cleanup(a)
    expect(await exists(a, 'parts', oldPath)).toBe(false)
    expect(await exists(a, 'parts', v2.path)).toBe(true)
  })

  it('content_sha256 must be a SHA-256', async () => {
    const v = await uploadFile(a, 'custom_hash', pkgBytes('hash'))
    const { error } = await a.client.from('custom_parts').insert({
      owner_id: a.id,
      part_id: 'custom_hash',
      name: 'hash',
      visibility: 'private',
      source: 'user',
      storage_path: `parts/${v.path}`,
      content_sha256: 'not-a-hash',
      size_bytes: v.size,
    })
    expect(error?.code).toBe('23514')
  })
})

describe('another user and part versions', () => {
  it('cannot point their part at my file, replace my version, or make my old file go', async () => {
    const v1 = await uploadFile(a, 'custom_guarded', pkgBytes('guarded v1'))
    const id = await pointRow(a, 'custom_guarded', v1, 'public')

    // B cannot claim A's file as their own part (so B's rows never keep or free A's files).
    const { error: claimError } = await b.client.from('custom_parts').insert({
      owner_id: b.id,
      part_id: 'custom_stolen',
      name: 'stolen',
      visibility: 'public',
      source: 'user',
      storage_path: `parts/${v1.path}`,
      content_sha256: v1.hash,
      size_bytes: v1.size,
    })
    expect(claimError).not.toBeNull()

    // B cannot put a "new version" into A's folder or move A's row.
    const fake = pkgBytes('evil')
    const fakePath = `${a.id}/custom_guarded/${sha(fake)}.cirkupart`
    const { error: uploadError } = await b.client.storage.from('parts').upload(fakePath, fake)
    expect(uploadError).not.toBeNull()
    const { data: moved } = await b.client
      .from('custom_parts')
      .update({ storage_path: `parts/${b.id}/x/${'0'.repeat(64)}.cirkupart` })
      .eq('id', id)
      .select()
    expect(moved).toEqual([])

    // A's new version queues v1; B's cleanup run does not touch it, A's does.
    const v2 = await uploadFile(a, 'custom_guarded', pkgBytes('guarded v2'))
    await pointRow(a, 'custom_guarded', v2, 'public')
    await cleanup(b)
    expect(await exists(a, 'parts', v1.path)).toBe(true)
    await cleanup(a)
    expect(await exists(a, 'parts', v1.path)).toBe(false)
    const { data: shared } = await b.client.rpc('get_shared_part', { p_id: id })
    expect(shared.content_sha256).toBe(v2.hash)
  })
})
