import { findTemplateOutputPin } from '../behaviours/templates'
import {
  CONTROL_KIND_LABEL,
  controlNeedsScript,
  findControlIssues,
  PART_CONTROL_LIMITS,
  partControlSchema,
  type PartControl,
} from '../sdk/controls'
import { partManifestSchema } from '../sdk/schema'
import type { PartManifest } from '../types'
import { listSpecPinIds } from '../spec/geometry'
import { PART_SPEC_LIMITS, partSpecSchema, type PartSpec } from '../spec/schema'
import { resolveControlSpots } from './controls'
import type { CustomPartBehaviour, CustomPartMeta } from './package'

/** Triangle budget for one custom part model (3D Asset Plan 7.6). */
export const CUSTOM_PART_TRIANGLE_BUDGET = 50_000

export interface CustomPartDraftPin {
  readonly id: string
  readonly label: string
  readonly type: string
  readonly voltage?: number
  /** Wire attach point in metres; required for "bring a model" parts. */
  readonly position3d?: readonly [number, number, number]
}

export interface CustomPartDraft {
  readonly id: string
  readonly name: string
  readonly category: string
  readonly description?: string
  readonly datasheet?: string | null
  /** Default properties (copied from the base part or the template). */
  readonly properties?: Readonly<Record<string, unknown>>
  readonly pins: readonly CustomPartDraftPin[]
  readonly controls?: readonly PartControl[]
  readonly spec: PartSpec | null
  readonly meta: Pick<CustomPartMeta, 'modelSource' | 'behaviour'>
  readonly hasModel: boolean
  readonly triangleCount: number
}

export type ScriptCheckState =
  | { readonly status: 'none' }
  | { readonly status: 'running' }
  | {
      readonly status: 'passed'
      /** What the script read and drove in the test run ("What it did"). */
      readonly summary?: {
        readonly reads: readonly string[]
        readonly controls?: readonly string[]
        readonly drives: readonly { readonly pin: string; readonly value: string }[]
      }
    }
  | { readonly status: 'failed'; readonly message: string }

export interface CustomPartCheckContext {
  /** Library parts, for "based on" behaviours and id clashes. */
  readonly library: ReadonlyMap<string, PartManifest>
  /** Behaviour-registry part ids from the library (parts that actually have a behaviour). */
  readonly behaviourPartIds?: ReadonlySet<string>
  readonly script?: ScriptCheckState
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Legs of buttons, potentiometers and resistors (passive), and unused pins, have no level of their own. */
export function pinNeedsVoltage(type: string): boolean {
  return type !== 'passive' && type !== 'nc'
}

/**
 * Builder checklist: every line is something still wrong. **Save** stays disabled until the list is
 * empty (World and Custom Parts v1, section E).
 */
export function checkCustomPartDraft(
  draft: CustomPartDraft,
  ctx: CustomPartCheckContext,
): string[] {
  const issues: string[] = []
  if (!draft.name.trim()) issues.push('Give the part a name')
  if (ctx.library.has(draft.id)) issues.push(`The id "${draft.id}" is already a library part`)

  if (draft.meta.modelSource === 'spec') {
    if (!draft.spec) {
      issues.push('The board has no shape yet')
    } else {
      const parsed = partSpecSchema.safeParse(draft.spec)
      if (!parsed.success) {
        for (const issue of parsed.error.issues.slice(0, 3)) {
          issues.push(`Board: ${issue.path.join('.')} ${issue.message}`.trim())
        }
      }
    }
  } else if (!draft.hasModel) {
    issues.push('Choose a .glb model')
  }

  if (draft.pins.length === 0) issues.push('Add at least one pin')
  if (draft.pins.length > PART_SPEC_LIMITS.maxPins) {
    issues.push(`Too many pins (${draft.pins.length}, limit ${PART_SPEC_LIMITS.maxPins})`)
  }

  const seen = new Set<string>()
  const dupes = new Set<string>()
  for (const pin of draft.pins) {
    if (seen.has(pin.id)) dupes.add(pin.id)
    seen.add(pin.id)
  }
  for (const id of dupes) issues.push(`Pin id "${id}" is used twice`)

  const noLabel = draft.pins.filter((p) => !p.label.trim()).length
  if (noLabel > 0) issues.push(`${plural(noLabel, 'pin has', 'pins have')} no label`)
  const noVoltage = draft.pins.filter(
    (p) => pinNeedsVoltage(p.type) && (p.voltage === undefined || !Number.isFinite(p.voltage)),
  ).length
  if (noVoltage > 0) issues.push(`${plural(noVoltage, 'pin has', 'pins have')} no voltage`)

  if (draft.meta.modelSource === 'glb') {
    const unplaced = draft.pins.filter((p) => !p.position3d).length
    if (unplaced > 0) {
      issues.push(`${plural(unplaced, "pin isn't", "pins aren't")} placed on the model yet`)
    }
  } else if (draft.spec) {
    const specPins = new Set(listSpecPinIds(draft.spec))
    const orphan = draft.pins.filter((p) => !specPins.has(p.id)).length
    if (orphan > 0) {
      issues.push(`${plural(orphan, "pin isn't", "pins aren't")} on a header or terminal`)
    }
  }

  if (draft.triangleCount > CUSTOM_PART_TRIANGLE_BUDGET) {
    issues.push(
      `Model has ${Math.round(draft.triangleCount / 1000)} k triangles (limit ${CUSTOM_PART_TRIANGLE_BUDGET / 1000} k)`,
    )
  }

  issues.push(...checkControls(draft))
  issues.push(...checkBehaviour(draft.meta.behaviour, draft, ctx))

  const manifest = buildDraftManifest(draft)
  const parsed = partManifestSchema.safeParse(manifest)
  if (!parsed.success && issues.length === 0) {
    const first = parsed.error.issues[0]
    issues.push(`part.json: ${first ? `${first.path.join('.')} ${first.message}` : 'invalid'}`)
  }
  return issues
}

function checkControls(draft: CustomPartDraft): string[] {
  const controls = draft.controls ?? []
  const issues: string[] = []
  if (controls.length > PART_CONTROL_LIMITS.maxControls) {
    issues.push(`Too many controls (${controls.length}, limit ${PART_CONTROL_LIMITS.maxControls})`)
  }
  for (const c of controls) {
    const parsed = partControlSchema.safeParse(c)
    const first = parsed.success ? undefined : parsed.error.issues[0]
    if (first) {
      issues.push(
        `${CONTROL_KIND_LABEL[c.kind]} "${c.id}": ${first.path.join('.')} ${first.message}`,
      )
    }
  }
  issues.push(...findControlIssues(controls, new Set(draft.pins.map((p) => p.id))))
  if (draft.meta.behaviour.kind !== 'script') {
    for (const c of controls) {
      if (!controlNeedsScript(c)) continue
      issues.push(
        `${CONTROL_KIND_LABEL[c.kind]} "${c.id}" sends its value to a script, but the part has no script`,
      )
    }
  }
  if (draft.meta.modelSource === 'spec' && draft.spec) {
    const features = new Set(draft.spec.features.map((f) => f.id))
    for (const c of controls) {
      const on = 'spot' in c ? c.spot?.featureId : undefined
      if (on !== undefined && !features.has(on)) {
        issues.push(`${CONTROL_KIND_LABEL[c.kind]} "${c.id}" is on "${on}", which isn't on the board`)
      }
    }
  }
  return issues
}

function checkBehaviour(
  behaviour: CustomPartBehaviour,
  draft: CustomPartDraft,
  ctx: CustomPartCheckContext,
): string[] {
  switch (behaviour.kind) {
    case 'none':
      return []
    case 'based_on': {
      const base = ctx.library.get(behaviour.partId)
      if (!base) return [`Behaviour is based on "${behaviour.partId}", which isn't in the library`]
      const basePins = new Set(base.pins.map((p) => p.id))
      const missing = draft.pins.filter(
        (p) => !basePins.has(p.id) && !['gnd', 'power', 'nc'].includes(p.type),
      )
      if (missing.length > 0) {
        const names = missing
          .slice(0, 3)
          .map((p) => p.id)
          .join(', ')
        return [
          `${plural(missing.length, 'pin', 'pins')} (${names}${missing.length > 3 ? '…' : ''}) ${missing.length === 1 ? "isn't" : "aren't"} on ${base.name}, so its behaviour can't use ${missing.length === 1 ? 'it' : 'them'}`,
        ]
      }
      return []
    }
    case 'template': {
      const pin = findTemplateOutputPin(behaviour.template, { pins: draft.pins as never })
      if (!pin) {
        return [
          behaviour.template === 'digital_out'
            ? 'The digital output template needs a digital pin (e.g. OUT)'
            : 'The analog output template needs an analog pin (e.g. AO)',
        ]
      }
      return []
    }
    case 'script': {
      const s = ctx.script ?? { status: 'none' }
      if (s.status === 'failed') return [`Behaviour script failed the sandbox test: ${s.message}`]
      if (s.status === 'running') return ['Testing the behaviour script…']
      if (s.status === 'none') return ['The behaviour script has not been tested yet']
      return []
    }
  }
}

/** Build the `part.json` manifest a draft saves as. */
export function buildDraftManifest(draft: CustomPartDraft): Record<string, unknown> {
  const manifest: Record<string, unknown> = {
    id: draft.id,
    name: draft.name.trim(),
    category: draft.category,
    fidelity: draft.meta.behaviour.kind === 'none' ? 'logic-level' : 'behavioural',
    pins: draft.pins.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      ...(p.voltage !== undefined ? { voltage: p.voltage } : {}),
      ...(p.position3d ? { position3d: [...p.position3d] } : {}),
    })),
    model: 'model.glb',
    thumbnail: 'thumbnail.png',
  }
  if (draft.properties && Object.keys(draft.properties).length > 0) {
    manifest.properties = { ...draft.properties }
  }
  if (draft.controls && draft.controls.length > 0) {
    manifest.controls = resolveControlSpots(draft.controls, draft.spec)
  }
  if (draft.description?.trim()) manifest.description = draft.description.trim()
  if (draft.datasheet?.trim()) manifest.datasheet = draft.datasheet.trim()
  if (draft.meta.behaviour.kind === 'based_on') {
    manifest.behaviour = `based_on:${draft.meta.behaviour.partId}`
  } else if (draft.meta.behaviour.kind === 'template') {
    manifest.behaviour = `template:${draft.meta.behaviour.template}`
  } else if (draft.meta.behaviour.kind === 'script') {
    manifest.behaviour = 'script'
  }
  return manifest
}
