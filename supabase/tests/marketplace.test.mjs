// Marketplace, stage 1 (ADR-109, ADR-110), against the LOCAL stack: what is public, the review rule,
// the limit of 5 live listings, downloads, reviews, reports and takedowns.
import { beforeAll, describe, expect, it } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { anonClient, env, newUser } from './helpers.mjs'

let maker, other, reviewer, anon, service

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

async function upload(user, bucket, ext, bytes, contentType) {
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`
  const { error } = await user.client.storage.from(bucket).upload(path, bytes, { contentType })
  if (error) throw error
  return path
}
const uploadFile = (user, text = `{"n":"${crypto.randomUUID()}"}`, ext = 'cirku') =>
  upload(user, 'market-files', ext, new TextEncoder().encode(text), 'application/json')
const uploadPicture = (user) => upload(user, 'market-pictures', 'png', PNG, 'image/png')

async function call(user, fn, args) {
  const { data, error } = await user.client.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

async function draft(user, title = 'Fire alarm', kind = 'setup') {
  const id = await call(user, 'market_save_draft', {
    p_listing: null,
    p_fields: { kind, file_path: await uploadFile(user), summary: { parts: 9 }, boards: ['Arduino Uno'] },
  })
  await call(user, 'market_save_draft', {
    p_listing: id,
    p_fields: {
      title,
      description: 'Press Run, then light the fire to try it.',
      licence: 'CC-BY-4.0',
      pictures: [await uploadPicture(user)],
    },
  })
  return id
}

async function latest(user, id) {
  const { data } = await user.client
    .from('market_versions')
    .select('*')
    .eq('listing_id', id)
    .order('number', { ascending: false })
    .limit(1)
  return data[0]
}

async function publish(user, title, kind) {
  const id = await draft(user, title, kind)
  await call(user, 'market_submit', { p_listing: id })
  const version = await latest(reviewer, id)
  await call(reviewer, 'market_decide', { p_version: version.id, p_decision: 'approved' })
  return id
}

const listing = async (client, id) =>
  (await client.from('market_listings').select('*').eq('id', id)).data?.[0]

async function newMaker(label) {
  const user = await newUser(label)
  await call(user, 'market_save_profile', { p_name: `${label} ${user.id.slice(0, 8)}` })
  return user
}

beforeAll(async () => {
  service = createClient(env.API_URL, env.SECRET_KEY || env.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  anon = anonClient()
  maker = await newMaker('maker')
  other = await newMaker('other')
  reviewer = await newUser('reviewer')
  const { error } = await service.from('market_reviewers').insert({ user_id: reviewer.id })
  if (error) throw error
})

describe('maker names', () => {
  it('must be chosen, are unique and cannot pretend to be Cirku', async () => {
    const fresh = await newUser('fresh')
    await expect(
      call(fresh, 'market_save_draft', { p_listing: null, p_fields: { kind: 'setup', file_path: 'x' } }),
    ).rejects.toThrow('market:no_profile')
    const { data } = await anon.from('market_profiles').select('name').eq('id', maker.id)
    await expect(call(fresh, 'market_save_profile', { p_name: data[0].name.toUpperCase() })).rejects.toThrow('already uses')
    await expect(call(fresh, 'market_save_profile', { p_name: 'Cirku Team' })).rejects.toThrow('kept for Cirku')
  })
})

describe('review before anything is public', () => {
  it('a draft and a listing in review are visible to nobody else', async () => {
    const id = await draft(maker)
    expect(await listing(anon, id)).toBeUndefined()
    expect(await listing(other.client, id)).toBeUndefined()
    expect(await latest(reviewer, id)).toBeUndefined() // drafts are private, also for reviewers
    await call(maker, 'market_submit', { p_listing: id })
    expect(await listing(anon, id)).toBeUndefined()
    expect(await latest(other, id)).toBeUndefined()
    expect((await latest(reviewer, id)).state).toBe('review')
    await expect(call(maker, 'market_save_draft', { p_listing: id, p_fields: { title: 'New' } })).rejects.toThrow('market:in_review')
    await call(maker, 'market_cancel_review', { p_listing: id })
    await call(maker, 'market_delete', { p_listing: id })
  })

  it('only reviewers can decide, and approval makes it public', async () => {
    const id = await draft(maker, 'Greenhouse')
    await call(maker, 'market_submit', { p_listing: id })
    const version = await latest(maker, id)
    await expect(
      call(maker, 'market_decide', { p_version: version.id, p_decision: 'approved' }),
    ).rejects.toThrow('market:not_reviewer')
    await expect(
      call(reviewer, 'market_decide', { p_version: version.id, p_decision: 'changes' }),
    ).rejects.toThrow('market:message')
    await call(reviewer, 'market_decide', { p_version: version.id, p_decision: 'approved' })
    const row = await listing(anon, id)
    expect(row).toMatchObject({ status: 'live', version: 1, title: 'Greenhouse', summary: { parts: 9 } })
    await call(maker, 'market_take_down', { p_listing: id })
  })

  it('an update stays hidden until it is approved, then the old file is queued for removal', async () => {
    const id = await publish(maker, 'Version one')
    const before = await listing(anon, id)
    await call(maker, 'market_save_draft', {
      p_listing: id,
      p_fields: { title: 'Version two', file_path: await uploadFile(maker) },
    })
    expect((await listing(anon, id)).title).toBe('Version one')
    await call(maker, 'market_submit', { p_listing: id })
    await call(reviewer, 'market_decide', { p_version: (await latest(reviewer, id)).id, p_decision: 'approved' })
    const after = await listing(anon, id)
    expect(after).toMatchObject({ title: 'Version two', version: 2 })
    expect(after.pictures).toEqual(before.pictures)
    const { data } = await service.rpc('storage_cleanup_claim', { p_owner: maker.id })
    const names = data.map((r) => r.object_name)
    expect(names).toContain(before.file_path)
    expect(names).not.toContain(after.file_path)
    expect(names).not.toContain(after.pictures[0])
    await service.rpc('storage_cleanup_finish', { p_done: data.map((r) => r.queue_id) })
    await call(maker, 'market_take_down', { p_listing: id })
  })

  it('tables cannot be written directly', async () => {
    const id = await draft(maker, 'Direct write')
    const update = await maker.client.from('market_listings').update({ status: 'live' }).eq('id', id)
    expect(update.error?.code).toBe('42501')
    const state = await maker.client.from('market_versions').update({ state: 'approved' }).eq('listing_id', id)
    expect(state.error?.code).toBe('42501')
    const self = await maker.client.from('market_reviewers').insert({ user_id: maker.id })
    expect(self.error?.code).toBe('42501')
    const direct = await maker.client.rpc('market_places_used', { p_owner: other.id })
    expect(direct.error).not.toBeNull()
    await call(maker, 'market_delete', { p_listing: id })
  })
})

describe('files', () => {
  it('cannot be swapped or removed by the maker, or attached by someone else', async () => {
    const id = await publish(maker, 'Fixed copy')
    const { file_path } = await listing(anon, id)
    const bucket = maker.client.storage.from('market-files')
    const swap = await bucket.upload(file_path, new TextEncoder().encode('evil'), { upsert: true })
    expect(swap.error).not.toBeNull()
    await bucket.remove([file_path])
    expect((await bucket.download(file_path)).error).toBeNull()
    await expect(
      call(other, 'market_save_draft', { p_listing: null, p_fields: { kind: 'setup', file_path } }),
    ).rejects.toThrow('market:no_file')
    const foreign = await other.client.storage
      .from('market-files')
      .upload(`${maker.id}/${crypto.randomUUID()}.cirku`, new Uint8Array([1]))
    expect(foreign.error).not.toBeNull()
    await call(maker, 'market_take_down', { p_listing: id })
  })

  it('a part needs a .cirkupart file', async () => {
    const file_path = await uploadFile(maker)
    await expect(
      call(maker, 'market_save_draft', { p_listing: null, p_fields: { kind: 'part', file_path } }),
    ).rejects.toThrow('market:wrong_file')
  })

  it('files over 10 MB are refused', async () => {
    const { error } = await maker.client.storage
      .from('market-files')
      .upload(`${maker.id}/${crypto.randomUUID()}.cirku`, new Uint8Array(10 * 1024 * 1024 + 1))
    expect(error).not.toBeNull()
  })
})

describe('limit of 5', () => {
  it('counts live and in-review listings; taking one down frees its place', async () => {
    const user = await newMaker('five')
    const ids = []
    for (let i = 0; i < 4; i++) ids.push(await publish(user, `Item ${i}`))
    const fifth = await draft(user, 'Fifth')
    await call(user, 'market_submit', { p_listing: fifth })
    expect((await call(user, 'market_me')).places_used).toBe(5)
    const sixth = await draft(user, 'Sixth')
    await expect(call(user, 'market_submit', { p_listing: sixth })).rejects.toThrow('limit:live_listings')
    // An update of a live listing needs no extra place.
    await call(user, 'market_save_draft', { p_listing: ids[0], p_fields: { title: 'Item 0b' } })
    await call(user, 'market_submit', { p_listing: ids[0] })
    await call(user, 'market_take_down', { p_listing: ids[1] })
    await call(user, 'market_submit', { p_listing: sixth })
    await expect(call(user, 'market_restore', { p_listing: ids[1] })).rejects.toThrow('limit:live_listings')
    await call(user, 'market_cancel_review', { p_listing: sixth })
    await call(user, 'market_restore', { p_listing: ids[1] })
    expect((await listing(anon, ids[1])).status).toBe('live')
  })

  it('holds when two are sent at the same moment', async () => {
    const user = await newMaker('race')
    for (let i = 0; i < 4; i++) await publish(user, `Item ${i}`)
    const [a, b] = [await draft(user, 'Race A'), await draft(user, 'Race B')]
    const results = await Promise.all([a, b].map((id) => user.client.rpc('market_submit', { p_listing: id })))
    expect(results.filter((r) => !r.error)).toHaveLength(1)
  })
})

describe('getting an item', () => {
  let id
  beforeAll(async () => {
    id = await publish(maker, 'Get me')
  })

  it('needs an account, and the file opens only after Get', async () => {
    const { file_path } = await listing(anon, id)
    expect((await anon.rpc('market_get', { p_listing: id })).error).not.toBeNull()
    expect((await other.client.storage.from('market-files').download(file_path)).error).not.toBeNull()
    const got = await call(other, 'market_get', { p_listing: id })
    expect(got).toMatchObject({ file_path, version: 1, kind: 'setup' })
    expect((await other.client.storage.from('market-files').download(file_path)).error).toBeNull()
    expect((await listing(anon, id)).got_count).toBe(1)
  })

  it('people keep it after the maker takes it down, but not after Cirku removes it', async () => {
    await expect(call(maker, 'market_delete', { p_listing: id })).rejects.toThrow('market:in_use')
    await call(maker, 'market_take_down', { p_listing: id })
    expect(await listing(anon, id)).toBeUndefined()
    await call(other, 'market_get', { p_listing: id })
    const stranger = await newUser('stranger')
    await expect(call(stranger, 'market_get', { p_listing: id })).rejects.toThrow('market:not_found')
    await expect(call(other, 'market_remove', { p_listing: id, p_reason: 'x' })).rejects.toThrow('market:not_reviewer')
    const { file_path } = await listing(other.client, id)
    await call(reviewer, 'market_remove', { p_listing: id, p_reason: 'Copied from someone else.' })
    await expect(call(other, 'market_get', { p_listing: id })).rejects.toThrow('market:not_found')
    expect((await other.client.storage.from('market-files').download(file_path)).error).not.toBeNull()
    await expect(call(maker, 'market_restore', { p_listing: id })).rejects.toThrow('market:removed')
  })

  it('looking in 3D opens the file without adding it to the library', async () => {
    const item = await publish(maker, 'Look at me')
    const visitor = await newUser('visitor')
    const { file_path } = await listing(anon, item)
    expect((await anon.rpc('market_look', { p_listing: item })).error).not.toBeNull()
    for (let i = 0; i < 2; i++) expect(await call(visitor, 'market_look', { p_listing: item })).toMatchObject({ file_path })
    expect((await visitor.client.storage.from('market-files').download(file_path)).error).toBeNull()
    const { data } = await visitor.client.from('market_library').select('listing_id')
    expect(data).toEqual([])
    expect((await listing(anon, item)).got_count).toBe(0)
    // Two looks in a row used one of the 30 downloads.
    for (let i = 0; i < 29; i++) await call(visitor, 'market_get', { p_listing: item })
    await expect(call(visitor, 'market_get', { p_listing: item })).rejects.toThrow('limit:downloads_per_day')
    await call(maker, 'market_take_down', { p_listing: item })
    await expect(call(await newUser('late'), 'market_look', { p_listing: item })).rejects.toThrow('market:not_found')
  })

  it('stops after 30 downloads a day', async () => {
    const item = await publish(maker, 'Popular')
    const user = await newUser('collector')
    for (let i = 0; i < 30; i++) await call(user, 'market_get', { p_listing: item })
    await expect(call(user, 'market_get', { p_listing: item })).rejects.toThrow('limit:downloads_per_day')
    await call(maker, 'market_take_down', { p_listing: item })
  })
})

describe('reviews and reports', () => {
  it('only people who got the item can review it, once each', async () => {
    const id = await publish(maker, 'Review me')
    await expect(call(other, 'market_write_review', { p_listing: id, p_stars: 5 })).rejects.toThrow('market:not_yours')
    await expect(call(maker, 'market_write_review', { p_listing: id, p_stars: 5 })).rejects.toThrow('market:not_yours')
    await call(other, 'market_get', { p_listing: id })
    await call(other, 'market_write_review', { p_listing: id, p_stars: 5, p_body: 'Ran the first time.' })
    await call(other, 'market_write_review', { p_listing: id, p_stars: 4 })
    expect(await listing(anon, id)).toMatchObject({ rating_count: 1, rating_sum: 4 })
    await call(other, 'market_delete_review', { p_listing: id })
    expect(await listing(anon, id)).toMatchObject({ rating_count: 0, rating_sum: 0 })
    await call(maker, 'market_take_down', { p_listing: id })
  })

  it('reports reach only reviewers', async () => {
    const id = await publish(maker, 'Report me')
    await call(other, 'market_report', { p_listing: id, p_reason: 'copied', p_body: 'This is mine.' })
    const { data: hidden } = await maker.client.from('market_reports').select('id').eq('listing_id', id)
    expect(hidden).toEqual([])
    const { data } = await reviewer.client.from('market_reports').select('*').eq('listing_id', id)
    expect(data).toHaveLength(1)
    await call(reviewer, 'market_resolve_report', { p_report: data[0].id })
  })
})

it('deleting an account removes its listings and their files', async () => {
  const user = await newMaker('leaver')
  const id = await publish(user, 'Goodbye')
  const { file_path } = await listing(anon, id)
  const { error } = await user.client.functions.invoke('delete-account', { method: 'POST' })
  expect(error).toBeNull()
  expect(await listing(service, id)).toBeUndefined()
  expect((await service.storage.from('market-files').download(file_path)).error).not.toBeNull()
})
