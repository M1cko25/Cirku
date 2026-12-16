// Step 4.9 (extends 4.8): custom part uploads. Only me = no row. Private parts are invisible to
// others; unlisted parts are readable by id/path but not listed; public parts are listed.
import { beforeAll, describe, expect, it } from 'vitest'
import { anonClient, newUser } from './helpers.mjs'

let a, b, anon
const pkg = new Uint8Array([80, 75, 3, 4, 1, 2, 3])

async function upload(user, partId, visibility) {
  const path = `${user.id}/${partId}.cirkupart`
  const { error: rowError } = await user.client.from('custom_parts').upsert(
    {
      owner_id: user.id,
      part_id: partId,
      name: partId,
      visibility,
      source: 'ai',
      storage_path: `parts/${path}`,
      size_bytes: pkg.byteLength,
    },
    { onConflict: 'owner_id,part_id' },
  )
  if (rowError) throw rowError
  const { error } = await user.client.storage.from('parts').upload(path, pkg, { upsert: true })
  if (error) throw error
  const { data } = await user.client.from('custom_parts').select('id')
    .eq('owner_id', user.id)
    .eq('part_id', partId)
    .single()
  return { id: data.id, path }
}

beforeAll(async () => {
  a = await newUser('pa')
  b = await newUser('pb')
  anon = anonClient()
})

describe('custom parts', () => {
  it('private parts: nobody else sees the row or the file', async () => {
    const p = await upload(a, 'custom_private_one', 'private')
    for (const client of [b.client, anon]) {
      const { data: rows } = await client.from('custom_parts').select('id').eq('id', p.id)
      expect(rows).toEqual([])
      const { data: file } = await client.storage.from('parts').download(p.path)
      expect(file).toBeNull()
      const { data: shared } = await client.rpc('get_shared_part', { p_id: p.id })
      expect(shared).toBeNull()
    }
  })

  it('unlisted parts: readable by id and path, not listed', async () => {
    const p = await upload(a, 'custom_unlisted_one', 'unlisted')
    const { data: listed } = await b.client.from('custom_parts').select('id').eq('id', p.id)
    expect(listed).toEqual([])
    const { data: shared } = await anon.rpc('get_shared_part', { p_id: p.id })
    expect(shared).toMatchObject({ part_id: 'custom_unlisted_one', source: 'ai', verified: false })
    const { data: file } = await anon.storage.from('parts').download(p.path)
    expect(file).not.toBeNull()
  })

  it('public parts are listed for everyone', async () => {
    const p = await upload(a, 'custom_public_one', 'public')
    const { data } = await anon.from('custom_parts').select('id, part_id').eq('id', p.id)
    expect(data).toHaveLength(1)
  })

  it('another user cannot change, delete or overwrite my parts', async () => {
    const p = await upload(a, 'custom_mine', 'public')
    const { data: updated } = await b.client
      .from('custom_parts')
      .update({ name: 'hacked' })
      .eq('id', p.id)
      .select()
    expect(updated).toEqual([])
    const { data: deleted } = await b.client.from('custom_parts').delete().eq('id', p.id).select()
    expect(deleted).toEqual([])
    const overwrite = await b.client.storage.from('parts').upload(p.path, pkg, { upsert: true })
    expect(overwrite.error).not.toBeNull()
    const { data: removed } = await b.client.storage.from('parts').remove([p.path])
    expect(removed).toEqual([])
    const { error: fakeRow } = await b.client.from('custom_parts').insert({
      owner_id: b.id,
      part_id: 'custom_fake',
      name: 'fake',
      storage_path: `parts/${a.id}/custom_mine.cirkupart`,
    })
    expect(fakeRow?.code).toBe('42501')
  })

  it('switching back to private hides an unlisted part again', async () => {
    const p = await upload(a, 'custom_toggle', 'unlisted')
    await a.client.from('custom_parts').update({ visibility: 'private' }).eq('id', p.id)
    const { data: file } = await anon.storage.from('parts').download(p.path)
    expect(file).toBeNull()
  })

  it('stops part uploads after the daily limit; visibility changes are free', async () => {
    const c = await newUser('plimit')
    const { data: limits } = await c.client.rpc('cirku_limits')
    let lastError = null
    for (let i = 0; i <= limits.part_uploads_per_day; i++) {
      const { error } = await c.client.from('custom_parts').insert({
        owner_id: c.id,
        part_id: `custom_l${i}`,
        name: `L${i}`,
        storage_path: `parts/${c.id}/custom_l${i}.cirkupart`,
        size_bytes: 10,
      })
      lastError = error
    }
    expect(lastError?.message).toMatch(/limit:part_uploads_per_day:You've uploaded many parts today/)
    const { error: visError } = await c.client
      .from('custom_parts')
      .update({ visibility: 'public' })
      .eq('part_id', 'custom_l0')
    expect(visError).toBeNull()
  })
})
