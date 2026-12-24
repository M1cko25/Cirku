import type { Platform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import type { ProjectDocument } from '@cirku/project-format'
import { assertUploadSize, CloudLimitError, storageFullMessage } from '@/services/cloud/cloudLimits'

/**
 * Converts a local project to the document stored in `project_versions` and back (step 4.4).
 * Binaries never go inline into the cloud document: room models (`scene.models[].glbBase64`) and
 * embedded custom part packages (`customParts[].cirkupartBase64`) are uploaded to the private
 * `models` bucket under `<uid>/<sha256>.<ext>` and replaced by `cirku-asset:models/<path>` refs.
 * Content addressing means an unchanged model is uploaded once.
 */
export const ASSET_REF_PREFIX = 'cirku-asset:'
export const MODELS_BUCKET = 'models'

export function isAssetRef(value: string): boolean {
  return value.startsWith(ASSET_REF_PREFIX)
}

export function parseAssetRef(ref: string): { bucket: string; path: string } | null {
  if (!isAssetRef(ref)) return null
  const rest = ref.slice(ASSET_REF_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash <= 0) return null
  return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) }
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function base64ByteLength(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, sortKeys(item)]),
  )
}

/** Same content, same hash: Postgres `jsonb` gives the keys back in another order. */
export async function cloudDocumentHash(doc: unknown): Promise<string> {
  const json = JSON.stringify(sortKeys(JSON.parse(JSON.stringify(doc))))
  return sha256Hex(new TextEncoder().encode(json))
}

/** The binaries of a project: every inline base64 blob that becomes a Storage object. */
export interface InlineBinary {
  kind: 'model' | 'part'
  ext: 'glb' | 'cirkupart'
  label: string
  base64: string
  set: (ref: string) => void
}

function collectBinaries(doc: ProjectDocument): InlineBinary[] {
  const out: InlineBinary[] = []
  for (const model of doc.scene.models ?? []) {
    if (isAssetRef(model.glbBase64)) continue
    out.push({
      kind: 'model',
      ext: 'glb',
      label: model.name,
      base64: model.glbBase64,
      set: (ref) => (model.glbBase64 = ref),
    })
  }
  for (const part of doc.customParts ?? []) {
    if (isAssetRef(part.cirkupartBase64)) continue
    out.push({
      kind: 'part',
      ext: 'cirkupart',
      label: part.partId,
      base64: part.cirkupartBase64,
      set: (ref) => (part.cirkupartBase64 = ref),
    })
  }
  return out
}

async function ensureUploaded(
  client: CirkuSupabase,
  ownerId: string,
  projectId: string | null,
  item: InlineBinary,
  forceUpload: boolean,
): Promise<string> {
  // Check the size before decoding so a huge model fails fast with a clear message.
  assertUploadSize(
    item.kind === 'model' ? 'model' : 'part',
    base64ByteLength(item.base64),
    item.label,
  )
  const bytes = base64ToBytes(item.base64)
  const path = `${ownerId}/${await sha256Hex(bytes)}.${item.ext}`
  // The asset row means "already uploaded". After a storage cleanup said the file is gone
  // (AssetMissingError), upload again regardless (ADR-039).
  const { data: existing } = forceUpload
    ? { data: null }
    : await client
        .from('assets')
        .select('id')
        .eq('storage_path', `${MODELS_BUCKET}/${path}`)
        .maybeSingle()
  if (!existing) {
    const { error: uploadError } = await client.storage
      .from(MODELS_BUCKET)
      .upload(path, bytes, { contentType: 'application/octet-stream', upsert: true })
    if (uploadError) {
      // The upload policy refuses new objects once the user's storage is full (step 4.7).
      const { data: hasRoom } = await client.rpc('storage_has_room')
      if (hasRoom === false) throw new CloudLimitError(storageFullMessage())
      throw uploadError
    }
    const { error: rowError } = await client.from('assets').insert({
      owner_id: ownerId,
      project_id: projectId,
      kind: item.kind,
      storage_path: `${MODELS_BUCKET}/${path}`,
      size_bytes: bytes.byteLength,
      meta: { name: item.label },
    })
    // A concurrent save may have inserted the same content-addressed row.
    if (rowError && rowError.code !== '23505') throw rowError
  }
  return `${ASSET_REF_PREFIX}${MODELS_BUCKET}/${path}`
}

export async function toCloudDocument(
  _platform: Platform,
  client: CirkuSupabase,
  doc: ProjectDocument,
  ownerId: string,
  projectId: string | null,
  options: { forceUpload?: boolean } = {},
): Promise<ProjectDocument> {
  const copy = structuredClone(doc) as ProjectDocument
  for (const item of collectBinaries(copy)) {
    item.set(await ensureUploaded(client, ownerId, projectId, item, options.forceUpload ?? false))
  }
  return copy
}

/** Turns asset refs back into inline base64 so the local `.cirku` is complete and works offline. */
export async function fromCloudDocument(
  client: CirkuSupabase,
  raw: unknown,
  signedUrls?: Record<string, string>,
): Promise<unknown> {
  if (!raw || typeof raw !== 'object') return raw
  const doc = structuredClone(raw) as Partial<ProjectDocument>
  const cache = new Map<string, string>()

  async function resolve(ref: string): Promise<string> {
    const cached = cache.get(ref)
    if (cached) return cached
    const parsed = parseAssetRef(ref)
    if (!parsed) return ref
    let bytes: Uint8Array
    const signed = signedUrls?.[ref]
    if (signed) {
      const res = await fetch(signed)
      if (!res.ok)
        throw new Error(`A model in this project could not be downloaded (${res.status}).`)
      bytes = new Uint8Array(await res.arrayBuffer())
    } else {
      const { data, error } = await client.storage.from(parsed.bucket).download(parsed.path)
      if (error || !data) throw new Error('A model in this project could not be downloaded.')
      bytes = new Uint8Array(await data.arrayBuffer())
    }
    const base64 = bytesToBase64(bytes)
    cache.set(ref, base64)
    return base64
  }

  for (const model of doc.scene?.models ?? []) {
    if (isAssetRef(model.glbBase64)) model.glbBase64 = await resolve(model.glbBase64)
  }
  for (const part of doc.customParts ?? []) {
    if (isAssetRef(part.cirkupartBase64)) part.cirkupartBase64 = await resolve(part.cirkupartBase64)
  }
  return doc
}

/** Every asset ref in a cloud document (the share function signs these). */
export function collectAssetRefs(doc: unknown): string[] {
  const refs = new Set<string>()
  const d = doc as Partial<ProjectDocument> | null
  for (const m of d?.scene?.models ?? []) if (isAssetRef(m.glbBase64)) refs.add(m.glbBase64)
  for (const p of d?.customParts ?? [])
    if (isAssetRef(p.cirkupartBase64)) refs.add(p.cirkupartBase64)
  return [...refs]
}
