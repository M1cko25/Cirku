import type { CirkuSupabase, Json } from '@cirku/supabase-client'
import type { MarketKind } from '@/services/market/pieces'
import { cloudErrorMessage } from '@/services/cloud/supabaseService'

/** Calls to the marketplace part of the database (migration `*_marketplace.sql`). */

export const FILES_BUCKET = 'market-files'
export const PICTURES_BUCKET = 'market-pictures'

export interface MarketItem {
  id: string
  kind: MarketKind
  status: 'new' | 'live' | 'down' | 'removed'
  version: number
  title: string
  pictures: string[]
  minAppVersion: string | null
  gotCount: number
  maker: string
  mine: boolean
}

export interface LibraryItem extends MarketItem {
  /** The version this person has; older than `version` means there is an update. */
  gotVersion: number
}

export interface MarketMe {
  hasProfile: boolean
  placesUsed: number
  limit: number
  fileBytes: number
  pictureBytes: number
}

export interface Declaration {
  type: 'part' | 'model'
  name: string
  origin: 'own' | 'allowed'
}

const FIELDS =
  'id,owner_id,kind,status,version,title,pictures,min_app_version,got_count,maker:market_profiles!owner_id(name)' as const

interface Row {
  id: string
  owner_id: string
  kind: string
  status: string
  version: number
  title: string
  pictures: string[]
  min_app_version: string | null
  got_count: number
  maker: { name: string } | null
}

const toItem = (r: Row, userId: string | null): MarketItem => ({
  id: r.id,
  kind: r.kind as MarketKind,
  status: r.status as MarketItem['status'],
  version: r.version,
  title: r.title,
  pictures: r.pictures,
  minAppVersion: r.min_app_version,
  gotCount: r.got_count,
  maker: r.maker?.name ?? '',
  mine: r.owner_id === userId,
})

/** Database refusals look like `limit:<name>:<message>` or `market:<name>:<message>`. */
export function marketError(err: unknown): { name: string | null; message: string } {
  const message = cloudErrorMessage(err)
  const known = /^(?:limit|market):(\w+):(.+)$/s.exec(message)
  return known ? { name: known[1]!, message: known[2]! } : { name: null, message }
}

/** `green ho` finds "Greenhouse": every word may be unfinished. */
export const searchQuery = (text: string): string =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .slice(0, 8)
    .map((w) => `${w}:*`)
    .join(' & ')

export async function listItems(
  client: CirkuSupabase,
  userId: string | null,
  options: { kind: MarketKind | null; search: string; count: number },
): Promise<MarketItem[]> {
  let query = client.from('market_listings').select(FIELDS).eq('status', 'live')
  if (options.kind) query = query.eq('kind', options.kind)
  const search = searchQuery(options.search)
  if (search) query = query.textSearch('search', search, { config: 'simple' })
  const { data, error } = await query
    .order('published_at', { ascending: false })
    .limit(options.count)
  if (error) throw error
  return (data as unknown as Row[]).map((r) => toItem(r, userId))
}

export async function getItem(
  client: CirkuSupabase,
  userId: string | null,
  id: string,
): Promise<MarketItem | null> {
  const { data, error } = await client
    .from('market_listings')
    .select(FIELDS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? toItem(data as unknown as Row, userId) : null
}

export async function listLibrary(client: CirkuSupabase, userId: string): Promise<LibraryItem[]> {
  const { data, error } = await client
    .from('market_library')
    .select(`version,listing:market_listings(${FIELDS})`)
    .eq('user_id', userId)
    .order('got_at', { ascending: false })
  if (error) throw error
  return (data as unknown as { version: number; listing: Row | null }[]).flatMap((r) =>
    r.listing ? [{ ...toItem(r.listing, userId), gotVersion: r.version }] : [],
  )
}

/** The person's own listings that can get a new version. Drafts have their title in the submission. */
export async function listMine(client: CirkuSupabase, userId: string): Promise<MarketItem[]> {
  const { data, error } = await client
    .from('market_listings')
    .select(`${FIELDS},versions:market_versions(number,title,pictures)`)
    .eq('owner_id', userId)
    .neq('status', 'removed')
    .order('created_at', { ascending: false })
  if (error) throw error
  type Draft = { number: number; title: string; pictures: string[] }
  return (data as unknown as (Row & { versions: Draft[] })[]).map((r) => {
    const latest = [...r.versions].sort((a, b) => b.number - a.number)[0]
    const item = toItem(r, userId)
    return {
      ...item,
      title: item.title || latest?.title || '',
      pictures: item.pictures.length ? item.pictures : (latest?.pictures ?? []),
    }
  })
}

export async function getMe(client: CirkuSupabase): Promise<MarketMe> {
  const { data, error } = await client.rpc('market_me')
  if (error) throw error
  const me = data as {
    profile: unknown
    places_used: number
    limits: { live_listings: number; file_bytes: number; picture_bytes: number }
  }
  return {
    hasProfile: me.profile !== null,
    placesUsed: me.places_used,
    limit: me.limits.live_listings,
    fileBytes: me.limits.file_bytes,
    pictureBytes: me.limits.picture_bytes,
  }
}

export async function saveProfile(client: CirkuSupabase, name: string): Promise<void> {
  const { error } = await client.rpc('market_save_profile', { p_name: name })
  if (error) throw error
}

export async function takeDown(client: CirkuSupabase, id: string): Promise<void> {
  const { error } = await client.rpc('market_take_down', { p_listing: id })
  if (error) throw error
}

async function upload(
  client: CirkuSupabase,
  bucket: string,
  path: string,
  body: Blob,
): Promise<string> {
  const { error } = await client.storage.from(bucket).upload(path, body, { contentType: body.type })
  if (error) {
    const { data: hasRoom } = await client.rpc('market_has_room')
    throw hasRoom === false
      ? new Error('Your marketplace space is full. Delete old listings first.')
      : error
  }
  return path
}

export interface Submission {
  /** The listing that gets a new version; null starts a new one. */
  listingId: string | null
  kind: MarketKind
  title: string
  file: Uint8Array
  picture: Blob | null
  boards: string[]
  summary: Json
  declarations: Declaration[]
  minAppVersion: string | null
}

/** Uploads the file and saves the draft. The maker finishes it on the website. */
export async function saveSubmission(
  client: CirkuSupabase,
  userId: string,
  s: Submission,
): Promise<string> {
  const ext = s.kind === 'part' ? 'cirkupart' : 'cirku'
  const filePath = await upload(
    client,
    FILES_BUCKET,
    `${userId}/${crypto.randomUUID()}.${ext}`,
    new Blob([s.file as BlobPart], { type: 'application/octet-stream' }),
  )
  const fields: Record<string, Json> = {
    kind: s.kind,
    file_path: filePath,
    boards: s.boards,
    summary: s.summary,
    declarations: s.declarations as unknown as Json,
    min_app_version: s.minAppVersion,
  }
  // An update keeps the title and pictures the maker chose on the website.
  if (!s.listingId) {
    fields.title = s.title
    if (s.picture) {
      const path = `${userId}/${crypto.randomUUID()}.png`
      fields.pictures = [await upload(client, PICTURES_BUCKET, path, s.picture)]
    }
  }
  const { data, error } = await client.rpc('market_save_draft', {
    p_listing: s.listingId as string,
    p_fields: fields,
  })
  if (error) throw error
  return data as string
}

/** Puts the item in the library (it counts as a download) and returns its file. */
export async function getFile(
  client: CirkuSupabase,
  id: string,
): Promise<{ kind: MarketKind; title: string; bytes: Uint8Array }> {
  const { data, error } = await client.rpc('market_get', { p_listing: id })
  if (error) throw error
  const got = data as { kind: MarketKind; title: string; file_path: string }
  const file = await client.storage.from(FILES_BUCKET).download(got.file_path)
  if (file.error || !file.data) throw new Error('The file could not be downloaded. Try again.')
  return { kind: got.kind, title: got.title, bytes: new Uint8Array(await file.data.arrayBuffer()) }
}

/** Is `current` older than `needed`? Unknown versions (development builds) are never too old. */
export function isOlder(current: string, needed: string | null): boolean {
  const parse = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number)
  const a = parse(current)
  const b = needed ? parse(needed) : undefined
  if (!a || !b) return false
  const i = a.findIndex((n, k) => n !== b[k])
  return i >= 0 && a[i]! < b[i]!
}
