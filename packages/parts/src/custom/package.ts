import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'
import { BEHAVIOUR_TEMPLATES } from '../behaviours/templates'
import { partManifestSchema, type ValidatedPartManifest } from '../sdk/schema'
import { partSpecSchema, type PartSpec } from '../spec/schema'

/**
 * `.cirkupart` package (3D Asset Plan 7.1): a zip with `part.json`, optional `spec.json`,
 * `cirku-part.json` (custom-part metadata), optional `behaviour.js`, `model.glb`, `thumbnail.png`
 * and `SOURCE.md`.
 */
export const CIRKUPART_FORMAT_VERSION = 1
export const CIRKUPART_EXTENSION = 'cirkupart'
/** Import refuses packages larger than this (zip or unzipped). */
export const CIRKUPART_MAX_BYTES = 25 * 1024 * 1024
/** Prefix for custom part ids, so they never clash with library ids. */
export const CUSTOM_PART_ID_PREFIX = 'custom_'

export const customPartBehaviourSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('based_on'), partId: z.string().min(1) }),
  z.object({ kind: z.literal('template'), template: z.enum(BEHAVIOUR_TEMPLATES) }),
  z.object({ kind: z.literal('script') }),
])

export const customPartMetaSchema = z.object({
  formatVersion: z.literal(CIRKUPART_FORMAT_VERSION).default(CIRKUPART_FORMAT_VERSION),
  /** `ai`: from a spec file / package an AI wrote. `user`: made by hand in the builder. */
  origin: z.enum(['ai', 'user']).default('user'),
  /** Ticked "I checked this part" in the builder. */
  verified: z.boolean().default(false),
  modelSource: z.enum(['spec', 'glb']).default('spec'),
  behaviour: customPartBehaviourSchema.default({ kind: 'none' }),
  createdAt: z.string().default(''),
  updatedAt: z.string().default(''),
  /** Which AI (or person) made it, from SOURCE.md or the spec file. */
  madeBy: z.string().max(120).optional(),
})

export type CustomPartBehaviour = z.infer<typeof customPartBehaviourSchema>
export type CustomPartMeta = z.infer<typeof customPartMetaSchema>

export interface CustomPartPackage {
  readonly manifest: ValidatedPartManifest
  /** `null` when the part uses its own `.glb` ("bring a model"). */
  readonly spec: PartSpec | null
  readonly meta: CustomPartMeta
  readonly modelGlb: Uint8Array | null
  readonly thumbnailPng: Uint8Array | null
  readonly behaviourScript: string | null
  readonly sourceMd: string
}

export type CirkuPartReadResult =
  | { readonly ok: true; readonly pkg: CustomPartPackage }
  | { readonly ok: false; readonly error: string }

function json(value: unknown): Uint8Array {
  return strToU8(`${JSON.stringify(value, null, 2)}\n`)
}

/** Badge text on a custom part card, or `null` once the user ticked "I checked this part". */
export function customPartBadge(meta: Pick<CustomPartMeta, 'origin' | 'verified'>): string | null {
  if (meta.verified) return null
  return meta.origin === 'ai' ? 'AI-made, unverified' : 'Custom'
}

/** Write a `.cirkupart` zip. Deterministic for the same input (fixed zip timestamps). */
export function writeCirkuPart(pkg: CustomPartPackage): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'part.json': json(pkg.manifest),
    'cirku-part.json': json(pkg.meta),
    'SOURCE.md': strToU8(pkg.sourceMd),
  }
  if (pkg.spec) files['spec.json'] = json(pkg.spec)
  if (pkg.behaviourScript !== null) files['behaviour.js'] = strToU8(pkg.behaviourScript)
  if (pkg.modelGlb) files['model.glb'] = pkg.modelGlb
  if (pkg.thumbnailPng) files['thumbnail.png'] = pkg.thumbnailPng
  // Fixed mtime keeps exports byte-identical across runs (zip needs a date >= 1980).
  return zipSync(files, { level: 6, mtime: new Date(Date.UTC(1980, 0, 1)) })
}

function parseJsonFile(files: Record<string, Uint8Array>, name: string): unknown {
  const bytes = files[name]
  if (!bytes) return undefined
  return JSON.parse(strFromU8(bytes))
}

/** Read and validate a `.cirkupart` zip. Never throws. */
export function readCirkuPart(bytes: Uint8Array): CirkuPartReadResult {
  if (bytes.byteLength > CIRKUPART_MAX_BYTES) {
    return { ok: false, error: 'This .cirkupart file is larger than 25 MB.' }
  }
  let files: Record<string, Uint8Array>
  try {
    let total = 0
    files = unzipSync(bytes, {
      filter(file) {
        total += file.originalSize
        // Only flat, known names; ignore folders and anything else in the zip.
        return (
          total <= CIRKUPART_MAX_BYTES &&
          !file.name.includes('/') &&
          !file.name.includes('\\') &&
          [
            'part.json',
            'spec.json',
            'cirku-part.json',
            'behaviour.js',
            'behaviour.ts',
            'model.glb',
            'thumbnail.png',
            'SOURCE.md',
          ].includes(file.name)
        )
      },
    })
    if (total > CIRKUPART_MAX_BYTES) {
      return { ok: false, error: 'This .cirkupart file unpacks to more than 25 MB.' }
    }
  } catch {
    return { ok: false, error: 'This file is not a valid .cirkupart (zip) package.' }
  }

  try {
    const manifestRaw = parseJsonFile(files, 'part.json')
    if (manifestRaw === undefined) return { ok: false, error: 'The package has no part.json.' }
    const manifest = partManifestSchema.safeParse(manifestRaw)
    if (!manifest.success) {
      const first = manifest.error.issues[0]
      return {
        ok: false,
        error: `part.json is not valid: ${first ? `${first.path.join('.')} ${first.message}` : ''}`.trim(),
      }
    }
    const specRaw = parseJsonFile(files, 'spec.json')
    let spec: PartSpec | null = null
    if (specRaw !== undefined) {
      const parsed = partSpecSchema.safeParse(specRaw)
      if (!parsed.success) {
        const first = parsed.error.issues[0]
        return {
          ok: false,
          error: `spec.json is not valid: ${first ? `${first.path.join('.')} ${first.message}` : ''}`.trim(),
        }
      }
      spec = parsed.data
    }
    const metaParsed = customPartMetaSchema.safeParse(parseJsonFile(files, 'cirku-part.json') ?? {})
    if (!metaParsed.success) {
      return { ok: false, error: 'cirku-part.json is not valid.' }
    }
    const scriptBytes = files['behaviour.js'] ?? files['behaviour.ts']
    const modelGlb = files['model.glb'] ?? null
    const meta: CustomPartMeta = {
      ...metaParsed.data,
      modelSource: spec ? metaParsed.data.modelSource : 'glb',
    }
    if (!spec && !modelGlb) {
      return { ok: false, error: 'The package has neither spec.json nor model.glb.' }
    }
    return {
      ok: true,
      pkg: {
        manifest: manifest.data,
        spec,
        meta,
        modelGlb,
        thumbnailPng: files['thumbnail.png'] ?? null,
        behaviourScript: scriptBytes ? strFromU8(scriptBytes) : null,
        sourceMd: files['SOURCE.md'] ? strFromU8(files['SOURCE.md']) : '',
      },
    }
  } catch (err) {
    return {
      ok: false,
      error: `Could not read the package: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}

/** Lowercase slug for a custom part id: `custom_<slug>_<suffix>`. */
export function makeCustomPartId(name: string, suffix: string): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'part'
  const cleanSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || '0'
  return `${CUSTOM_PART_ID_PREFIX}${slug}_${cleanSuffix}`
}

export function isCustomPartId(partId: string): boolean {
  return partId.startsWith(CUSTOM_PART_ID_PREFIX)
}

/** Default `SOURCE.md` text (datasheet name/link, who made it, date). */
export function buildSourceMd(input: {
  name: string
  datasheet?: string | null
  madeBy?: string
  date: string
}): string {
  return [
    `# ${input.name}`,
    '',
    `- Datasheet / source: ${input.datasheet || 'not given'}`,
    `- Made by: ${input.madeBy || 'Cirku Part Builder'}`,
    `- Date: ${input.date}`,
    '',
  ].join('\n')
}
