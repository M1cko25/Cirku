// Compiled code of shared projects (ADR-113), against the LOCAL stack: only the owner writes it, only
// people with a working link read it, and it goes away with the project.
import { beforeAll, describe, expect, it } from 'vitest'
import { anonClient, newUser, syncProject } from './helpers.mjs'

const HASH = 'abcdef0123456789'
const DATA = 'H4sIAAAAAAACA8tIzcnJBwCGphA2BQAAAA=='
const board = (data = DATA, hash = HASH) => ({ hash, data })

let a, b, anon, project, slug
const save = (user, boards, id = project.project_id) =>
  user.client.rpc('save_project_firmware', { p_project_id: id, p_boards: boards })

/** What the share Edge Function passes on to a signed-out visitor. */
async function open() {
  const { data, error } = await anon.rpc('get_share_document', { p_slug: slug })
  if (error) throw error
  return data
}

beforeAll(async () => {
  a = await newUser('fw-a')
  b = await newUser('fw-b')
  anon = anonClient()
  project = await syncProject(a, 'Shared blink')
  const { data, error } = await a.client.rpc('create_share_link', {
    p_project_id: project.project_id,
  })
  if (error) throw error
  slug = data.slug
})

describe('compiled code of a shared project', () => {
  it('a link without compiled code opens with an empty list', async () => {
    const body = await open()
    expect(body.document.name).toBe('Shared blink')
    expect(body.firmware).toEqual({})
  })

  it('the owner saves it, a signed-out visitor gets it, and a new upload replaces it', async () => {
    expect((await save(a, { 'uno-1': board(), 'uno-2': board() })).error).toBeNull()
    expect((await open()).firmware).toEqual({ 'uno-1': board(), 'uno-2': board() })
    expect((await save(a, { 'uno-1': board('QUJD') })).error).toBeNull()
    expect((await open()).firmware).toEqual({ 'uno-1': board('QUJD') })
  })

  it('counts toward the storage of the owner', async () => {
    await save(a, {})
    const { data: before } = await a.client.rpc('storage_used')
    await save(a, { 'uno-1': board() })
    const { data: after } = await a.client.rpc('storage_used')
    expect(after - before).toBe(DATA.length)
  })

  it('nobody else can write it, and nobody can read the table directly', async () => {
    expect((await save(b, { 'uno-1': board('RVZJTA==') })).error.code).toBe('42501')
    expect((await save({ client: anon }, { 'uno-1': board() })).error).not.toBeNull()
    for (const client of [a.client, b.client, anon]) {
      expect((await client.from('project_firmware').select('*')).error.code).toBe('42501')
      const { error } = await client.from('project_firmware').insert({
        project_id: project.project_id,
        part_instance_id: 'x',
        source_hash: HASH,
        data: DATA,
        size_bytes: 1,
      })
      expect(error.code).toBe('42501')
    }
    expect((await open()).firmware['uno-1'].data).toBe(DATA)
  })

  it('refuses broken and oversized lists, and keeps what was there', async () => {
    for (const bad of [
      null,
      [],
      { 'uno-1': 'x' },
      { 'uno-1': board('<script>') },
      { 'uno-1': board(DATA, 'nope') },
      { 'uno-1': { hash: HASH } },
      { '': board() },
    ]) {
      expect((await save(a, bad)).error, JSON.stringify(bad)).not.toBeNull()
    }
    const big = await save(a, { 'uno-1': board('A'.repeat(4 * 1024 * 1024 + 4)) })
    expect(big.error.message).toContain('limit:firmware_bytes:')
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`u${i}`, board()]))
    expect((await save(a, many)).error.message).toContain('limit:firmware_bytes:')
    expect((await open()).firmware['uno-1'].data).toBe(DATA)
  })

  it('is gone for visitors when the link is off, and deleted with the project', async () => {
    await a.client
      .from('share_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('slug', slug)
    expect(await open()).toBeNull()
    const { error } = await a.client.from('projects').delete().eq('id', project.project_id)
    expect(error).toBeNull()
    expect((await save(a, { 'uno-1': board() })).error.code).toBe('42501')
  })
})
