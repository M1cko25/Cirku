// Step 4.8: one user cannot read or change another user's private projects, versions, assets,
// storage objects or share links. Runs against the LOCAL stack only.
import { beforeAll, describe, expect, it } from 'vitest'
import { anonClient, newUser, syncProject } from './helpers.mjs'

let a, b, anon, aProject

beforeAll(async () => {
  a = await newUser('a')
  b = await newUser('b')
  anon = anonClient()
  aProject = await syncProject(a, 'A private project')
})

describe('profiles', () => {
  it('each user reads only their own profile', async () => {
    const { data: own } = await a.client.from('profiles').select('id')
    expect(own.map((r) => r.id)).toEqual([a.id])
    const { data: other } = await b.client.from('profiles').select('id').eq('id', a.id)
    expect(other).toEqual([])
    const { data: anonRows } = await anon.from('profiles').select('id')
    expect(anonRows ?? []).toEqual([]) // anon has no privilege on profiles
  })

  it('a user can rename themselves but never change their plan', async () => {
    const { error: nameError } = await a.client
      .from('profiles')
      .update({ display_name: 'Alice' })
      .eq('id', a.id)
    expect(nameError).toBeNull()
    const { error: planError } = await a.client.from('profiles').update({ plan: 'free' }).eq('id', a.id)
    expect(planError?.code).toBe('42501')
    const { data } = await b.client.from('profiles').update({ display_name: 'hacked' }).eq('id', a.id).select()
    expect(data).toEqual([])
  })
})

describe('projects and versions', () => {
  it('another user and anon cannot see a private project or its versions', async () => {
    for (const client of [b.client, anon]) {
      const { data: projects } = await client.from('projects').select('id').eq('id', aProject.project_id)
      expect(projects).toEqual([])
      const { data: versions } = await client
        .from('project_versions')
        .select('id')
        .eq('project_id', aProject.project_id)
      expect(versions).toEqual([])
    }
    const { data: own } = await a.client.from('projects').select('id').eq('id', aProject.project_id)
    expect(own).toHaveLength(1)
  })

  it('another user cannot change, delete or add versions to it', async () => {
    const { data: updated } = await b.client
      .from('projects')
      .update({ title: 'hacked' })
      .eq('id', aProject.project_id)
      .select()
    expect(updated).toEqual([])
    const { data: deleted } = await b.client.from('projects').delete().eq('id', aProject.project_id).select()
    expect(deleted).toEqual([])
    const { error: versionError } = await b.client.from('project_versions').insert({
      project_id: aProject.project_id,
      document: { hacked: true },
    })
    expect(versionError?.code).toBe('42501')
    const { error: ownerError } = await b.client
      .from('projects')
      .insert({ owner_id: a.id, local_id: crypto.randomUUID(), title: 'fake' })
    expect(ownerError?.code).toBe('42501')
  })

  it('even the owner cannot write versions directly (limits live in save_project_version)', async () => {
    const p = await syncProject(a, 'Direct version test')
    const { error: insertError } = await a.client.from('project_versions').insert({
      project_id: p.project_id,
      document: { huge: true },
      size_bytes: 0,
    })
    expect(insertError?.code).toBe('42501')
    const { data: updated } = await a.client
      .from('project_versions')
      .update({ size_bytes: 0 })
      .eq('id', p.version_id)
      .select()
    expect(updated ?? []).toEqual([])
  })

  it('save_project_version reports a conflict when another PC synced first', async () => {
    const p = await syncProject(a, 'Conflict test')
    const second = await a.client.rpc('save_project_version', {
      p_local_id: p.localId,
      p_title: 'Conflict test',
      p_document: { id: p.localId, name: 'Conflict test', v: 2 },
      p_device_name: 'LAPTOP-2',
      p_base_version_id: p.version_id,
    })
    expect(second.data.status).toBe('ok')
    const stale = await a.client.rpc('save_project_version', {
      p_local_id: p.localId,
      p_title: 'Conflict test',
      p_document: { id: p.localId, name: 'Conflict test', v: 3 },
      p_device_name: 'DESKTOP-1',
      p_base_version_id: p.version_id,
    })
    expect(stale.data).toMatchObject({ status: 'conflict', device_name: 'LAPTOP-2' })
    const forced = await a.client.rpc('save_project_version', {
      p_local_id: p.localId,
      p_title: 'Conflict test',
      p_document: { id: p.localId, name: 'Conflict test', v: 3 },
      p_device_name: 'DESKTOP-1',
      p_base_version_id: p.version_id,
      p_force: true,
    })
    expect(forced.data.status).toBe('ok')
  })

  it('public projects are readable by everyone; unlisted are not listed', async () => {
    const p = await syncProject(a, 'Visibility test')
    await a.client.from('projects').update({ visibility: 'unlisted' }).eq('id', p.project_id)
    const { data: unlisted } = await b.client.from('projects').select('id').eq('id', p.project_id)
    expect(unlisted).toEqual([])
    await a.client.from('projects').update({ visibility: 'public' }).eq('id', p.project_id)
    const { data: pub } = await anon.from('projects').select('id').eq('id', p.project_id)
    expect(pub).toHaveLength(1)
    const { data: pubVersions } = await anon.from('project_versions').select('id').eq('project_id', p.project_id)
    expect(pubVersions).toHaveLength(1)
  })

  it('anon cannot sync', async () => {
    const { error } = await anon.rpc('save_project_version', {
      p_local_id: crypto.randomUUID(),
      p_title: 'x',
      p_document: {},
      p_device_name: 'x',
    })
    expect(error).not.toBeNull()
  })
})

describe('assets and storage', () => {
  const glb = new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0])

  it('another user cannot read, overwrite or delete my models', async () => {
    const path = `${a.id}/private.glb`
    const up = await a.client.storage.from('models').upload(path, glb, { contentType: 'application/octet-stream' })
    expect(up.error).toBeNull()
    const { error: assetError } = await a.client
      .from('assets')
      .insert({ owner_id: a.id, kind: 'model', storage_path: `models/${path}`, size_bytes: 8 })
    expect(assetError).toBeNull()

    const { data: bDownload } = await b.client.storage.from('models').download(path)
    expect(bDownload).toBeNull()
    const { data: anonDownload } = await anon.storage.from('models').download(path)
    expect(anonDownload).toBeNull()
    const { data: signed } = await b.client.storage.from('models').createSignedUrl(path, 60)
    expect(signed).toBeNull()
    const { data: bList } = await b.client.storage.from('models').list(a.id)
    expect(bList).toEqual([])
    const overwrite = await b.client.storage.from('models').upload(path, glb, { upsert: true })
    expect(overwrite.error).not.toBeNull()
    const intoA = await b.client.storage.from('models').upload(`${a.id}/evil.glb`, glb)
    expect(intoA.error).not.toBeNull()
    const { data: removed } = await b.client.storage.from('models').remove([path])
    expect(removed).toEqual([])
    const { data: still } = await a.client.storage.from('models').download(path)
    expect(still).not.toBeNull()

    const { data: assets } = await b.client.from('assets').select('id').eq('owner_id', a.id)
    expect(assets).toEqual([])
    const { error: fakeAsset } = await b.client
      .from('assets')
      .insert({ owner_id: b.id, kind: 'model', storage_path: `models/${a.id}/x.glb` })
    expect(fakeAsset?.code).toBe('42501')
  })

  it('thumbnails are public to read but only the owner writes', async () => {
    const png = new Uint8Array([137, 80, 78, 71])
    const path = `${a.id}/${aProject.project_id}.png`
    const up = await a.client.storage.from('thumbnails').upload(path, png, { contentType: 'image/png', upsert: true })
    expect(up.error).toBeNull()
    const res = await fetch(anon.storage.from('thumbnails').getPublicUrl(path).data.publicUrl)
    expect(res.status).toBe(200)
    const evil = await b.client.storage.from('thumbnails').upload(path, png, { contentType: 'image/png', upsert: true })
    expect(evil.error).not.toBeNull()
  })

  it('storage_used counts only my own data', async () => {
    const { data: aUsed } = await a.client.rpc('storage_used')
    const { data: bUsed } = await b.client.rpc('storage_used')
    expect(Number(aUsed)).toBeGreaterThan(0)
    expect(Number(bUsed)).toBe(0)
  })
})

describe('share links', () => {
  let slug

  beforeAll(async () => {
    const { data, error } = await a.client.rpc('create_share_link', { p_project_id: aProject.project_id })
    if (error) throw error
    slug = data.slug
  })

  it('nobody else can list, create, switch or delete my links', async () => {
    for (const client of [b.client, anon]) {
      const { data } = await client.from('share_links').select('slug')
      expect(data ?? []).toEqual([])
    }
    const { error: insertError } = await b.client
      .from('share_links')
      .insert({ slug: 'AAAAAAAAAAAA', project_id: aProject.project_id })
    expect(insertError).not.toBeNull()
    const { error: shareOther } = await b.client.rpc('create_share_link', { p_project_id: aProject.project_id })
    expect(shareOther).not.toBeNull()
    const { data: switched } = await b.client
      .from('share_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('slug', slug)
      .select()
    expect(switched ?? []).toEqual([])
    const { error: deleteError } = await a.client.from('share_links').delete().eq('slug', slug)
    expect(deleteError).not.toBeNull()
  })

  it('anyone with the slug reads the project; nobody after it is switched off', async () => {
    const { data: info } = await anon.rpc('get_share_info', { p_slug: slug })
    expect(info.title).toBe('A private project')
    expect(info).not.toHaveProperty('project_id')
    const { data: wrong } = await anon.rpc('get_share_info', { p_slug: 'NoSuchSlug123' })
    expect(wrong).toBeNull()
    await a.client.from('share_links').update({ revoked_at: new Date().toISOString() }).eq('slug', slug)
    const { data: off } = await anon.rpc('get_share_document', { p_slug: slug })
    expect(off).toBeNull()
    await a.client.rpc('create_share_link', { p_project_id: aProject.project_id })
    const { data: on } = await anon.rpc('get_share_document', { p_slug: slug })
    expect(on.document.name).toBe('A private project')
  })
})

describe('ai_usage', () => {
  it('clients cannot write usage rows', async () => {
    const { error } = await a.client.from('ai_usage').insert({ user_id: a.id, tokens: 1 })
    expect(error).not.toBeNull()
  })
})

describe('limits (4.7)', () => {
  it('stops new share links after the daily limit', async () => {
    const c = await newUser('limit')
    const { data: limits } = await c.client.rpc('cirku_limits')
    let lastError = null
    for (let i = 0; i <= limits.share_links_per_day; i++) {
      const p = await syncProject(c, `Limit ${i}`)
      const { error } = await c.client.rpc('create_share_link', { p_project_id: p.project_id })
      lastError = error
    }
    expect(lastError?.message).toMatch(/limit:share_links_per_day:You've made many share links today/)
  })

  it('refuses a project version above the size cap', async () => {
    const { data: limits } = await a.client.rpc('cirku_limits')
    const big = { id: crypto.randomUUID(), pad: 'x'.repeat(limits.document_bytes + 10) }
    const { error } = await a.client.rpc('save_project_version', {
      p_local_id: big.id,
      p_title: 'Big',
      p_document: big,
      p_device_name: 'TEST-PC',
    })
    expect(error?.message).toMatch(/limit:document_bytes:This project is too big to sync/)
  })

  it('refuses a model above the bucket cap', async () => {
    const big = new Uint8Array(50 * 1024 * 1024 + 1)
    const { error } = await a.client.storage.from('models').upload(`${a.id}/big.glb`, big)
    expect(error).not.toBeNull()
  })
})
