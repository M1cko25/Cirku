import {
  CIRKUPART_EXTENSION,
  customPartBadge,
  readCirkuPart,
  writeCirkuPart,
  type CustomPartPackage,
} from '@cirku/parts/custom'
import type { EmbeddedCustomPart, ProjectDocument } from '@cirku/project-format'
import { base64ToUint8Array, uint8ArrayToBase64 } from '@cirku/scene'
import type { Platform } from '@cirku/ui'
import { resolvePartGroup } from '@/services/partsCatalog'
import type { CustomPartRecord } from '@/types/customParts'
import type { CatalogPartItem } from '@/types/parts'

/** App-data folder for custom parts (`$APPDATA/custom-parts/`, narrow fs scope in capabilities). */
export const CUSTOM_PARTS_DIR = 'custom-parts'

function partFilePath(partId: string): string {
  return `${CUSTOM_PARTS_DIR}/${partId}.${CIRKUPART_EXTENSION}`
}

export interface LoadCustomPartsResult {
  packages: CustomPartPackage[]
  errors: string[]
}

/** Read every `.cirkupart` in `custom-parts/`. Bad files are reported, not thrown. */
export async function loadLocalCustomParts(platform: Platform): Promise<LoadCustomPartsResult> {
  const packages: CustomPartPackage[] = []
  const errors: string[] = []
  let names: string[]
  try {
    names = await platform.listAppDataDir(CUSTOM_PARTS_DIR)
  } catch (err) {
    return { packages, errors: [`Could not read custom parts: ${String(err)}`] }
  }
  for (const name of names.filter((n) => n.endsWith(`.${CIRKUPART_EXTENSION}`)).sort()) {
    try {
      const bytes = await platform.readAppDataBinaryFile(`${CUSTOM_PARTS_DIR}/${name}`)
      if (!bytes) continue
      const result = readCirkuPart(bytes)
      if (result.ok) packages.push(result.pkg)
      else errors.push(`${name}: ${result.error}`)
    } catch (err) {
      errors.push(`${name}: ${String(err)}`)
    }
  }
  return { packages, errors }
}

export async function saveLocalCustomPart(
  platform: Platform,
  pkg: CustomPartPackage,
): Promise<void> {
  await platform.writeAppDataBinaryFile(partFilePath(pkg.manifest.id), writeCirkuPart(pkg))
}

export async function deleteLocalCustomPart(platform: Platform, partId: string): Promise<void> {
  await platform.removeAppDataFile(partFilePath(partId))
}

/** Save dialog + write. Returns the chosen path, or `null` if cancelled. */
export async function exportCustomPartFile(
  platform: Platform,
  pkg: CustomPartPackage,
): Promise<string | null> {
  const safe = pkg.manifest.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || pkg.manifest.id
  const path = await platform.saveFileDialog({
    title: 'Export custom part',
    defaultPath: `${safe}.${CIRKUPART_EXTENSION}`,
    filters: [{ name: 'Cirku part', extensions: [CIRKUPART_EXTENSION] }],
  })
  if (!path) return null
  const finalPath = path.toLowerCase().endsWith(`.${CIRKUPART_EXTENSION}`)
    ? path
    : `${path}.${CIRKUPART_EXTENSION}`
  await platform.writeBinaryFile(finalPath, writeCirkuPart(pkg))
  return finalPath
}

export type PickResult<T> = { ok: true; value: T } | { ok: false; error: string } | null

export async function pickCirkuPartFile(
  platform: Platform,
): Promise<PickResult<CustomPartPackage>> {
  const path = await platform.openFileDialog({
    title: 'Import .cirkupart',
    filters: [{ name: 'Cirku part', extensions: [CIRKUPART_EXTENSION] }],
  })
  if (!path) return null
  try {
    const result = readCirkuPart(await platform.readBinaryFile(path))
    return result.ok ? { ok: true, value: result.pkg } : { ok: false, error: result.error }
  } catch (err) {
    return { ok: false, error: `Could not read the file: ${String(err)}` }
  }
}

export async function pickSpecFile(
  platform: Platform,
): Promise<PickResult<{ raw: unknown; fileName: string }>> {
  const path = await platform.openFileDialog({
    title: 'Open spec file',
    filters: [{ name: 'Part spec', extensions: ['json'] }],
  })
  if (!path) return null
  try {
    const raw: unknown = JSON.parse(await platform.readTextFile(path))
    return { ok: true, value: { raw, fileName: path.split(/[\\/]/).pop() ?? path } }
  } catch (err) {
    return { ok: false, error: `This file is not valid JSON: ${String(err)}` }
  }
}

export async function pickGlbFile(
  platform: Platform,
): Promise<PickResult<{ bytes: Uint8Array; fileName: string }>> {
  const path = await platform.openFileDialog({
    title: 'Use my own .glb',
    filters: [{ name: 'glTF binary', extensions: ['glb'] }],
  })
  if (!path) return null
  try {
    return {
      ok: true,
      value: {
        bytes: await platform.readBinaryFile(path),
        fileName: path.split(/[\\/]/).pop() ?? path,
      },
    }
  } catch (err) {
    return { ok: false, error: `Could not read the model: ${String(err)}` }
  }
}

/**
 * Keep a copy of every custom part the project uses inside the project, so it opens on other PCs
 * (World and Custom Parts v1, section E). Unused embedded parts are dropped. Deterministic order.
 */
export function embedUsedCustomParts(
  project: ProjectDocument,
  packages: ReadonlyMap<string, CustomPartPackage>,
): ProjectDocument {
  const used = [...new Set(project.parts.map((p) => p.partId))].sort()
  const previous = new Map((project.customParts ?? []).map((e) => [e.partId, e]))
  const embedded: EmbeddedCustomPart[] = []
  for (const partId of used) {
    const pkg = packages.get(partId)
    if (pkg) {
      embedded.push({ partId, cirkupartBase64: uint8ArrayToBase64(writeCirkuPart(pkg)) })
    } else {
      const kept = previous.get(partId)
      if (kept) embedded.push(kept)
    }
  }
  if (embedded.length === 0) {
    if (!project.customParts) return project
    const { customParts: _dropped, ...rest } = project
    void _dropped
    return rest
  }
  return { ...project, customParts: embedded }
}

/** Unpack custom parts embedded in a project file. Broken entries are skipped. */
export function extractEmbeddedCustomParts(project: ProjectDocument): CustomPartPackage[] {
  const out: CustomPartPackage[] = []
  for (const entry of project.customParts ?? []) {
    try {
      const result = readCirkuPart(base64ToUint8Array(entry.cirkupartBase64))
      if (result.ok && result.pkg.manifest.id === entry.partId) out.push(result.pkg)
    } catch {
      // Skip a damaged entry; the part shows as a missing model.
    }
  }
  return out
}

export function customRecordToCatalogItem(record: CustomPartRecord): CatalogPartItem {
  const m = record.pkg.manifest
  return {
    id: m.id,
    name: m.name,
    displayName: m.name,
    category: m.category,
    group: resolvePartGroup(m),
    fidelity: m.fidelity,
    thumbnailUrl: record.thumbnailUrl,
    modelUrl: record.modelUrl,
    pinCount: m.pins.length,
    pins: m.pins,
    properties: m.properties ?? {},
    custom: { badge: customPartBadge(record.pkg.meta), source: record.source },
  }
}

/** Blob URL for bytes, or `undefined` where blob URLs are unavailable (tests). */
export function bytesToObjectUrl(bytes: Uint8Array | null, type: string): string | undefined {
  if (!bytes || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return undefined
  }
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
}

export function revokeObjectUrl(url: string | undefined) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url)
  }
}
