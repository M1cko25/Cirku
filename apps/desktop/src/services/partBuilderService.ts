import {
  BEHAVIOUR_TEMPLATE_PROPERTIES,
  BEHAVIOUR_TEMPLATES,
  PART_CATEGORIES,
  type PartManifest,
} from '@cirku/parts'
import {
  buildDraftManifest,
  makeCustomPartId,
  type CustomPartBehaviour,
  type CustomPartDraft,
  type CustomPartPackage,
} from '@cirku/parts/custom'
import {
  createBlankPartSpec,
  defaultFeaturePinId,
  listFeaturePinIds,
  parsePartSpec,
  type PartSpec,
  type SpecPinPoint,
} from '@cirku/parts/spec'
import type { BuilderPinRow, PartBuilderDraft } from '@/types/customParts'

/** Pure Part Builder logic (step 3.9). The partBuilder store adds async work and state. */

export const BUILDER_PIN_TYPES = [
  'digital',
  'analog',
  'pwm',
  'power',
  'gnd',
  'i2c',
  'spi',
  'uart',
  'onewire',
  'passive',
  'terminal',
  'nc',
] as const

export const BUILDER_CATEGORIES = PART_CATEGORIES

export function randomSuffix(): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Math.floor(Math.random() * 1e12)}`
  return uuid
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6)
    .toLowerCase()
}

/** Best guess for a new pin's type and voltage from its id (the user can change both). */
export function guessPinDefaults(id: string): Pick<BuilderPinRow, 'type' | 'voltage'> {
  const u = id.toUpperCase()
  if (/^(GND|VSS)(_\d+)?$/.test(u)) return { type: 'gnd', voltage: 0 }
  if (/^(5V|VCC5)(_\d+)?$/.test(u)) return { type: 'power', voltage: 5 }
  if (/^(3V3|3\.3V)(_\d+)?$/.test(u)) return { type: 'power', voltage: 3.3 }
  if (/^(VCC|VIN|VDD|V\+)(_\d+)?$/.test(u)) return { type: 'power' }
  if (/^A\d+$/.test(u) || u === 'AO') return { type: 'analog' }
  if (u === 'SDA' || u === 'SCL') return { type: 'i2c' }
  return { type: 'digital' }
}

export function newDraftBase(now: string): PartBuilderDraft {
  return {
    editingId: null,
    id: makeCustomPartId('part', randomSuffix()),
    name: '',
    category: 'sensors',
    description: '',
    datasheet: '',
    modelSource: 'spec',
    spec: createBlankPartSpec(),
    userGlb: null,
    userGlbName: null,
    userGlbTriangles: 0,
    pins: [],
    behaviour: { kind: 'none' },
    properties: {},
    origin: 'user',
    verified: false,
    madeBy: '',
    behaviourScript: null,
    createdAt: now,
  }
}

/** Keep pin rows in step with the spec's headers/terminals: add new ids, drop removed ones, update positions. */
export function syncPinsWithSpec(
  rows: readonly BuilderPinRow[],
  specPins: readonly SpecPinPoint[],
): BuilderPinRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return specPins.map((p) => {
    const existing = byId.get(p.id)
    const position3d: [number, number, number] = [p.position[0], p.position[1], p.position[2]]
    if (existing) return { ...existing, position3d }
    return { id: p.id, label: p.id, ...guessPinDefaults(p.id), position3d }
  })
}

/** Rename a pin in the spec (writes the header/terminal `pinIds`). Returns `null` if not found. */
export function renamePinInSpec(spec: PartSpec, oldId: string, newId: string): PartSpec | null {
  for (let i = 0; i < spec.features.length; i++) {
    const f = spec.features[i]!
    if (f.kind !== 'header' && f.kind !== 'screw_terminal') continue
    const ids = listFeaturePinIds(f)
    const n = ids.indexOf(oldId)
    if (n < 0) continue
    const pinIds = ids.slice()
    pinIds[n] = newId
    // Store only up to the last non-default id to keep spec.json short.
    let last = pinIds.length - 1
    while (last >= 0 && pinIds[last] === defaultFeaturePinId(f.id, last + 1)) last--
    const features = spec.features.slice()
    features[i] = { ...f, pinIds: last >= 0 ? pinIds.slice(0, last + 1) : undefined }
    return { ...spec, features }
  }
  return null
}

export function behaviourDefaultProperties(
  behaviour: CustomPartBehaviour,
  library: ReadonlyMap<string, PartManifest>,
): Record<string, unknown> {
  if (behaviour.kind === 'template') return { ...BEHAVIOUR_TEMPLATE_PROPERTIES[behaviour.template] }
  if (behaviour.kind === 'based_on') return { ...(library.get(behaviour.partId)?.properties ?? {}) }
  return {}
}

/** The id a draft saves under (new parts get a slug from their name). */
export function finalPartId(draft: PartBuilderDraft): string {
  if (draft.editingId) return draft.editingId
  const suffix = draft.id.split('_').pop() ?? randomSuffix()
  return makeCustomPartId(draft.name || 'part', suffix)
}

export function draftToCheckInput(draft: PartBuilderDraft, triangleCount: number): CustomPartDraft {
  return {
    id: finalPartId(draft),
    name: draft.name,
    category: draft.category,
    description: draft.description,
    datasheet: draft.datasheet || null,
    properties: draft.properties,
    pins: draft.pins,
    spec: draft.modelSource === 'spec' ? draft.spec : null,
    meta: { modelSource: draft.modelSource, behaviour: draft.behaviour },
    hasModel: draft.modelSource === 'spec' || draft.userGlb !== null,
    triangleCount,
  }
}

export function draftManifest(draft: PartBuilderDraft): Record<string, unknown> {
  return buildDraftManifest(draftToCheckInput(draft, 0))
}

/** Draft for editing a saved custom part. */
export function draftFromPackage(
  pkg: CustomPartPackage,
  options: { editing: boolean; now: string },
): PartBuilderDraft {
  const base = newDraftBase(options.now)
  const m = pkg.manifest
  return {
    ...base,
    editingId: options.editing ? m.id : null,
    id: options.editing ? m.id : base.id,
    name: m.name,
    category: m.category,
    description: m.description ?? '',
    datasheet: m.datasheet ?? '',
    modelSource: pkg.spec ? 'spec' : 'glb',
    spec: pkg.spec ?? createBlankPartSpec(),
    userGlb: pkg.spec ? null : pkg.modelGlb,
    userGlbName: pkg.spec ? null : 'model.glb',
    pins: m.pins.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      voltage: p.voltage,
      position3d: p.position3d ? [p.position3d[0], p.position3d[1], p.position3d[2]] : undefined,
    })),
    behaviour: pkg.meta.behaviour,
    properties: { ...(m.properties ?? {}) },
    origin: pkg.meta.origin,
    verified: options.editing ? pkg.meta.verified : false,
    madeBy: pkg.meta.madeBy ?? '',
    behaviourScript: pkg.behaviourScript,
    createdAt: options.editing && pkg.meta.createdAt ? pkg.meta.createdAt : options.now,
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

export type SpecFileDraftResult =
  { ok: true; draft: PartBuilderDraft } | { ok: false; error: string }

/**
 * Draft from a `spec.json` an AI wrote. Accepts a bare spec (`{ body, features }`) or a wrapper with
 * part info: `{ name, category, description, datasheet, madeBy, basedOn | template, pins, spec }`.
 */
export function draftFromSpecFile(
  raw: unknown,
  library: ReadonlyMap<string, PartManifest>,
  now: string,
): SpecFileDraftResult {
  if (!raw || typeof raw !== 'object')
    return { ok: false, error: 'The spec file is not a JSON object.' }
  const obj = raw as Record<string, unknown>
  const specRaw = obj.spec ?? (obj.body ? { body: obj.body, features: obj.features } : undefined)
  if (!specRaw) return { ok: false, error: 'The spec file has no "body" (board shape).' }
  const parsed = parsePartSpec(specRaw)
  if (!parsed.ok)
    return {
      ok: false,
      error: `The spec file has problems: ${parsed.issues.slice(0, 3).join('; ')}`,
    }

  const draft = newDraftBase(now)
  draft.spec = parsed.spec
  draft.origin = 'ai'
  draft.name = str(obj.name) ?? ''
  const category = str(obj.category)
  if (category && (PART_CATEGORIES as readonly string[]).includes(category))
    draft.category = category
  draft.description = str(obj.description) ?? ''
  draft.datasheet = str(obj.datasheet) ?? ''
  draft.madeBy = str(obj.madeBy) ?? str(obj.made_by) ?? 'AI (spec file)'
  const basedOn = str(obj.basedOn) ?? str(obj.based_on)
  const template = str(obj.template)
  if (basedOn && library.has(basedOn)) draft.behaviour = { kind: 'based_on', partId: basedOn }
  else if (template && (BEHAVIOUR_TEMPLATES as readonly string[]).includes(template)) {
    draft.behaviour = {
      kind: 'template',
      template: template as (typeof BEHAVIOUR_TEMPLATES)[number],
    }
  }
  draft.properties = behaviourDefaultProperties(draft.behaviour, library)
  if (typeof obj.behaviourScript === 'string') {
    draft.behaviourScript = obj.behaviourScript
    draft.behaviour = { kind: 'script' }
  }
  if (Array.isArray(obj.pins)) {
    draft.pins = obj.pins
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
      .map((p) => ({
        id: String(p.id ?? ''),
        label: String(p.label ?? p.id ?? ''),
        type: typeof p.type === 'string' ? p.type : 'digital',
        voltage: typeof p.voltage === 'number' ? p.voltage : undefined,
      }))
      .filter((p) => p.id)
  }
  return { ok: true, draft }
}
