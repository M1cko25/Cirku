import { z } from 'zod'
import {
  BEHAVIOUR_TEMPLATE_PROPERTIES,
  BEHAVIOUR_TEMPLATES,
  PART_CATEGORIES,
  createDefaultBehaviourRegistry,
  type PartManifest,
} from '@cirku/parts'
import {
  buildDraftManifest,
  buildSourceMd,
  checkCustomPartDraft,
  customPartMetaSchema,
  makeCustomPartId,
  pinNeedsVoltage,
  CUSTOM_PART_TRIANGLE_BUDGET,
  type CustomPartBehaviour,
  type CustomPartDraft,
  type CustomPartPackage,
  type ScriptCheckState,
} from '@cirku/parts/custom'
import {
  LIVE_CONTROL_PART_IDS,
  PART_CONTROL_LIMITS,
  PART_PIN_TYPES,
  partControlInputSchema,
  partControlSchema,
  partManifestSchema,
  type PartControl,
  type PartControlSpot,
} from '@cirku/parts/sdk'
import {
  buildSpecGeometry,
  getSpecFeatureSpot,
  getPartSpecJsonSchema,
  listSpecPinIds,
  parsePartSpec,
  renderSpecPng,
  PART_SPEC_LIMITS,
  type PartSpec,
  type SpecFeature,
} from '@cirku/parts/spec'

/**
 * AI-made custom parts (step 6.8, ADR-061): a draft is a spec plus the part facts an AI gives
 * (name, pins, "based on" board). These pure functions create, check and draw a draft; the app's
 * host stores drafts for the session and saves them to My parts the same way the Part Builder does.
 */

export const DRAFT_PIN_TYPES = PART_PIN_TYPES

export interface CustomPartDraftPin {
  id: string
  label: string
  type: string
  voltage?: number
}

export interface CustomPartDraftData {
  /** `custom_<slug>_<hash of the name>`: the same name always gives the same id. */
  partId: string
  name: string
  category: string
  description: string
  datasheet: string
  madeBy: string
  spec: PartSpec
  pins: CustomPartDraftPin[]
  /** What people press, slide, type or tap on the part (Custom Controls v1). */
  controls: PartControl[]
  behaviour: CustomPartBehaviour
  /** JavaScript of a script behaviour (7.9); the draft cannot be saved until `scriptTest` passed. */
  behaviourScript?: string
  scriptTest?: ScriptTestResult
  properties: Record<string, unknown>
}

/** Result of test-running a draft's script in the sandbox (same test as the Part Builder's Test). */
export type ScriptTestResult =
  | {
      ok: true
      reads: string[]
      /** Controls the script read. */
      controls?: string[]
      drives: { pin: string; value: string }[]
    }
  | { ok: false; message: string }

export const customPartInputSchema = z.object({
  name: z.string().min(1).max(60).describe('Part name shown in the parts list, e.g. "gizDuino".'),
  category: z
    .enum(PART_CATEGORIES)
    .default('sensors')
    .describe('Use "boards" for a microcontroller board.'),
  description: z.string().max(500).optional(),
  datasheet: z
    .string()
    .max(500)
    .optional()
    .describe('Where the facts came from: a link or the name of the PDF.'),
  madeBy: z.string().max(120).optional().describe('Who made it. Defaults to "AI".'),
  spec: z
    .record(z.string(), z.unknown())
    .describe('The part geometry (see get_part_spec_schema): { body, features }.'),
  pins: z
    .array(
      z.object({
        id: z.string().min(1).describe('A pin id that exists in the spec (header or terminal).'),
        label: z.string().min(1).max(40).optional(),
        type: z.enum(PART_PIN_TYPES).optional(),
        voltage: z.number().min(0).max(60).optional().describe('Logic or supply level in volts.'),
      }),
    )
    .max(PART_SPEC_LIMITS.maxPins)
    .optional()
    .describe(
      'Optional changes to pins the spec creates. Every pin of a header or screw terminal exists already; list a pin here only to set its label, type or voltage.',
    ),
  basedOn: z
    .string()
    .optional()
    .describe(
      'Make the part behave like an existing part. For a board, name its MCU twin: "uno" (ATmega328P, Uno-compatible, e.g. gizDuino), "nano", "pro_mini" or "mega2560". It then compiles and runs sketches as that board. Pin ids must match that part (D13, A0, 5V, ...).',
    ),
  controls: z
    .array(partControlInputSchema)
    .max(PART_CONTROL_LIMITS.maxControls)
    .optional()
    .describe(
      'Hands-on controls people use while the simulation runs: button, switch, slider, number, text, or tap (hold an object from a list against the part, like a card or a finger). A script reads them as inputs.controls.<id>. Without a script, a button or switch can connect two pins (action { kind: "connect_pins", pins: ["OUT", "GND"] }) and a slider can set a pin voltage (action { kind: "set_voltage", pin: "VRX", atMin: 0, atMax: 5 }).',
    ),
  template: z
    .enum(BEHAVIOUR_TEMPLATES)
    .optional()
    .describe('A small built-in behaviour (digital or analog output) instead of basedOn.'),
  script: z
    .string()
    .max(64 * 1024)
    .optional()
    .describe(
      'JavaScript behaviour instead of basedOn/template: `module.exports = { create(ctx) { return { step(inputs) { return { pinDrives: { OUT: { mode: "output_high" } }, analogVoltages: { AO: 1.2 } } }, reset() {} } } }`. inputs = { timeMs, dtMs, pins: { ID: { digital, voltage, level } }, environment, controls: { ID: value } }. It runs in a sandbox (no network, no storage, no real time; Math.random is seeded), about every 5 ms of simulated time, and is test-run before the part can be saved. Pin ids must be pins of the part.',
    ),
})
export type CustomPartInput = z.infer<typeof customPartInputSchema>

export interface DraftValidation {
  ok: boolean
  /** Problems that stop Save. Each says what is wrong and how to fix it. */
  errors: string[]
  /** Worth a look but not blocking. */
  warnings: string[]
  triangleCount: number
  /** Board size in millimetres: width, height, depth. */
  sizeMm: [number, number, number]
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0').slice(0, 6)
}

const BOARD_ALIASES = ['uno', 'nano', 'pro_mini', 'mega2560']

/** Library parts a custom part can copy its behaviour from (parts with a behaviour, plus the AVR boards). */
export function listBasedOnChoices(library: ReadonlyMap<string, PartManifest>): string[] {
  const ids = new Set(createDefaultBehaviourRegistry().listPartIds())
  for (const id of [...BOARD_ALIASES, ...LIVE_CONTROL_PART_IDS]) ids.add(id)
  return [...ids].filter((id) => library.has(id)).sort()
}

export function guessPin(id: string): Pick<CustomPartDraftPin, 'type' | 'voltage'> {
  const u = id.toUpperCase()
  if (/^(GND|VSS)(_?\d+)?$/.test(u)) return { type: 'gnd', voltage: 0 }
  if (/^(5V|VCC5)(_?\d+)?$/.test(u)) return { type: 'power', voltage: 5 }
  if (/^(3V3|3\.3V)(_?\d+)?$/.test(u)) return { type: 'power', voltage: 3.3 }
  if (/^(VCC|VIN|VDD|V\+)(_?\d+)?$/.test(u)) return { type: 'power' }
  if (/^A\d+$/.test(u) || u === 'AO') return { type: 'analog' }
  if (u === 'SDA' || u === 'SCL') return { type: 'i2c' }
  return { type: 'digital' }
}

function behaviourText(b: CustomPartBehaviour): string {
  switch (b.kind) {
    case 'based_on':
      return `behaves like "${b.partId}"`
    case 'template':
      return `built-in "${b.template}" behaviour`
    case 'script':
      return 'behaviour script'
    default:
      return 'no behaviour (looks and wires only)'
  }
}
export { behaviourText as describeBehaviour }

function specIssueText(issues: readonly string[]): string[] {
  return issues.slice(0, 12).map((i) => `spec.${i}`)
}

export type CreateDraftResult =
  { ok: true; draft: CustomPartDraftData } | { ok: false; errors: string[] }

/** Turn what the AI sent into a draft. Returns readable errors when the spec itself can't be read. */
export function createCustomPartDraft(
  input: CustomPartInput,
  library: ReadonlyMap<string, PartManifest>,
): CreateDraftResult {
  const errors: string[] = []
  const parsed = parsePartSpec(input.spec)
  if (!parsed.ok) {
    return {
      ok: false,
      errors: [
        ...specIssueText(parsed.issues),
        'Call get_part_spec_schema for the allowed fields and an example.',
      ],
    }
  }
  const spec = parsed.spec

  let behaviour: CustomPartBehaviour = { kind: 'none' }
  if ([input.basedOn, input.template, input.script].filter(Boolean).length > 1) {
    errors.push('Use only one of basedOn, template or script.')
  } else if (input.basedOn) {
    const choices = listBasedOnChoices(library)
    if (!choices.includes(input.basedOn)) {
      errors.push(
        `basedOn "${input.basedOn}" can't be copied. Choose one of: ${choices.join(', ')}.`,
      )
    } else {
      behaviour = { kind: 'based_on', partId: input.basedOn }
    }
  } else if (input.template) {
    behaviour = { kind: 'template', template: input.template }
  } else if (input.script?.trim()) {
    behaviour = { kind: 'script' }
  }

  const specPins = [...new Set(listSpecPinIds(spec))]
  const known = new Set(specPins)
  for (const p of input.pins ?? []) {
    if (!known.has(p.id)) {
      const shown = specPins.slice(0, 20).join(', ')
      errors.push(
        `pins: "${p.id}" is not a pin of any header or screw terminal in the spec. Pins the spec creates: ${shown}${specPins.length > 20 ? ', …' : ''}. Add it with pinIds on a header, or fix the id.`,
      )
    }
  }
  const controls: PartControl[] = []
  for (const control of input.controls ?? []) {
    let spot: PartControlSpot | undefined
    const on = 'spot' in control ? control.spot : undefined
    if (on !== undefined) {
      const at = getSpecFeatureSpot(spec, on)
      if (!at) {
        errors.push(
          `controls: "${control.id}" has spot "${on}", which is not a feature id of the spec. Use one of: ${spec.features.map((f) => f.id).join(', ') || '(none yet)'}.`,
        )
        continue
      }
      spot = {
        featureId: on,
        position: [at.position[0], at.position[1], at.position[2]],
        sizeMm: [at.sizeMm[0], at.sizeMm[1]],
        rotationDeg: at.rotationDeg,
      }
    }
    const parsed = partControlSchema.safeParse({ ...control, spot })
    if (parsed.success) controls.push(parsed.data)
    else {
      for (const i of parsed.error.issues.slice(0, 3)) {
        errors.push(`controls: "${control.id}" ${i.path.join('.')} ${i.message}`)
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors }

  const base = behaviour.kind === 'based_on' ? library.get(behaviour.partId) : undefined
  const basePins = new Map((base?.pins ?? []).map((p) => [p.id, p]))
  const overrides = new Map((input.pins ?? []).map((p) => [p.id, p]))
  const pins: CustomPartDraftPin[] = specPins.map((id) => {
    const o = overrides.get(id)
    const b = basePins.get(id)
    const g = guessPin(id)
    const type = o?.type ?? b?.type ?? g.type
    const voltage = o?.voltage ?? b?.voltage ?? g.voltage
    return {
      id,
      label: o?.label ?? id,
      type,
      ...(voltage !== undefined ? { voltage } : {}),
    }
  })

  const properties =
    behaviour.kind === 'template'
      ? { ...BEHAVIOUR_TEMPLATE_PROPERTIES[behaviour.template] }
      : behaviour.kind === 'based_on'
        ? { ...(base?.properties ?? {}) }
        : {}

  return {
    ok: true,
    draft: {
      partId: makeCustomPartId(input.name, fnv1a(input.name.trim().toLowerCase())),
      name: input.name.trim(),
      category: input.category,
      description: input.description?.trim() ?? '',
      datasheet: input.datasheet?.trim() ?? '',
      madeBy: input.madeBy?.trim() || 'AI',
      spec,
      pins,
      controls,
      behaviour,
      ...(behaviour.kind === 'script' ? { behaviourScript: input.script } : {}),
      properties,
    },
  }
}

function isUrl(text: string): boolean {
  try {
    return /^https?:/.test(new URL(text).protocol + '')
  } catch {
    return false
  }
}

/** The draft's script test as the checklist's state (untested scripts block Save). */
function scriptState(draft: CustomPartDraftData): ScriptCheckState {
  const t = draft.scriptTest
  if (!t) return { status: 'none' }
  return t.ok
    ? {
        status: 'passed',
        summary: { reads: t.reads, controls: t.controls ?? [], drives: t.drives },
      }
    : { status: 'failed', message: t.message }
}

/** The shape the Part Builder's checklist checks (the same rules gate "Save"). */
export function draftToCheckInput(draft: CustomPartDraftData): CustomPartDraft {
  return {
    id: draft.partId,
    name: draft.name,
    category: draft.category,
    description: draft.description,
    datasheet: isUrl(draft.datasheet) ? draft.datasheet : null,
    properties: draft.properties,
    pins: draft.pins,
    controls: draft.controls,
    spec: draft.spec,
    meta: { modelSource: 'spec', behaviour: draft.behaviour },
    hasModel: true,
    triangleCount: buildSpecGeometry(draft.spec).triangleCount,
  }
}

interface Rect {
  id: string
  x0: number
  x1: number
  z0: number
  z1: number
}

function footprint(f: SpecFeature): Rect | null {
  let w: number
  let d: number
  if (f.kind === 'header') {
    w = f.cols * f.pitchMm
    d = f.rows * f.pitchMm
  } else if (f.kind === 'screw_terminal') {
    w = f.count * f.pitchMm
    d = 7.5
  } else if (f.kind === 'chip' || f.kind === 'box') {
    w = f.widthMm
    d = f.depthMm
  } else {
    return null
  }
  const rad = (f.rotationDeg * Math.PI) / 180
  const hw = (Math.abs(w * Math.cos(rad)) + Math.abs(d * Math.sin(rad))) / 2
  const hd = (Math.abs(w * Math.sin(rad)) + Math.abs(d * Math.cos(rad))) / 2
  return { id: f.id, x0: f.xMm - hw, x1: f.xMm + hw, z0: f.yMm - hd, z1: f.yMm + hd }
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 - 0.2 && b.x0 < a.x1 - 0.2 && a.z0 < b.z1 - 0.2 && b.z0 < a.z1 - 0.2
}

function listText(ids: readonly string[], max = 6): string {
  return ids.length > max
    ? `${ids.slice(0, max).join(', ')} and ${ids.length - max} more`
    : ids.join(', ')
}

/**
 * Check a draft the way the Part Builder does (errors stop Save), plus geometry and pin sanity,
 * with messages that say what to change in the spec or the pins.
 */
export function validateCustomPartDraft(
  draft: CustomPartDraftData,
  library: ReadonlyMap<string, PartManifest>,
): DraftValidation {
  // An earlier save of this same part is not a clash: saving replaces it.
  const others = new Map(library)
  others.delete(draft.partId)
  const errors: string[] = []
  const warnings: string[] = []
  const geometry = buildSpecGeometry(draft.spec)
  const specPinIds = listSpecPinIds(draft.spec)
  const body = draft.spec.body

  // Duplicate pin ids across headers / terminals.
  const counts = new Map<string, number>()
  for (const id of specPinIds) counts.set(id, (counts.get(id) ?? 0) + 1)
  const dupes = [...counts].filter(([, n]) => n > 1).map(([id]) => id)
  if (dupes.length > 0) {
    errors.push(
      `Pin ids used more than once: ${listText(dupes)}. Every pin needs its own id; set pinIds on the headers (e.g. "D0".."D13") so no two pins share one.`,
    )
  }

  // Generic checklist lines (the same list the Part Builder shows), minus the ones we word better.
  for (const issue of checkCustomPartDraft(draftToCheckInput(draft), {
    library: others,
    script: scriptState(draft),
  })) {
    if (/pins? (has|have) no voltage|pins? (isn't|aren't) on a header|is used twice/.test(issue)) {
      continue
    }
    errors.push(issue)
  }

  const noVoltage = draft.pins
    .filter((p) => pinNeedsVoltage(p.type) && p.voltage === undefined)
    .map((p) => p.id)
  if (noVoltage.length > 0) {
    errors.push(
      `No voltage for pin ${listText(noVoltage)}. Set it in pins, e.g. pins: [{ "id": "${noVoltage[0]}", "voltage": 5 }] (5 for 5 V logic, 3.3 for 3.3 V logic; supply pins use their supply level).`,
    )
  }
  for (const p of draft.pins) {
    if (p.type === 'gnd' && p.voltage !== undefined && p.voltage !== 0) {
      errors.push(`Pin ${p.id} is a ground pin but has voltage ${p.voltage}. Set voltage to 0.`)
    }
    if (p.type === 'power' && p.voltage === 0) {
      errors.push(
        `Pin ${p.id} is a power pin with voltage 0. Give it its supply voltage (5, 3.3, ...).`,
      )
    }
  }

  // Pins that copy a base part must match it.
  if (draft.behaviour.kind === 'based_on') {
    const base = library.get(draft.behaviour.partId)
    if (base) {
      const basePins = new Map(base.pins.map((p) => [p.id, p]))
      const matching = draft.pins.filter((p) => basePins.has(p.id))
      if (matching.length === 0) {
        errors.push(
          `None of the pins match ${base.name}. Name the header pins like ${base.name} does (${listText(
            base.pins.map((p) => p.id),
            8,
          )}) so the board can use its behaviour.`,
        )
      }
      for (const p of matching) {
        const b = basePins.get(p.id)!
        if (b.type !== p.type && !(b.type === 'digital' && ['pwm', 'analog'].includes(p.type))) {
          warnings.push(`Pin ${p.id} is "${p.type}" but on ${base.name} it is "${b.type}".`)
        }
      }
    }
  } else if (draft.category === 'boards') {
    warnings.push(
      'This board has no behaviour, so it cannot run firmware. Set basedOn to the MCU it uses: "uno" for an ATmega328P/644 Uno-compatible board.',
    )
  }

  // Geometry sanity.
  const halfW = body.widthMm / 2 + 0.5
  const halfD = body.depthMm / 2 + 0.5
  const outside = geometry.pins.filter(
    (p) => Math.abs(p.position[0] * 1000) > halfW || Math.abs(p.position[2] * 1000) > halfD,
  )
  if (outside.length > 0) {
    warnings.push(
      `Pin ${listText(outside.map((p) => p.id))} sits outside the ${body.widthMm} × ${body.depthMm} mm board. Move the header (xMm, yMm run from the board centre) or make the board bigger.`,
    )
  }
  const rects = draft.spec.features.map(footprint).filter((r): r is Rect => r !== null)
  const clashes: string[] = []
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (overlap(rects[i]!, rects[j]!)) clashes.push(`${rects[i]!.id}/${rects[j]!.id}`)
    }
  }
  if (clashes.length > 0) {
    warnings.push(`These parts overlap on the board: ${listText(clashes)}. Move one of them.`)
  }
  const close: string[] = []
  for (let i = 0; i < geometry.pins.length; i++) {
    for (let j = i + 1; j < geometry.pins.length; j++) {
      const a = geometry.pins[i]!
      const b = geometry.pins[j]!
      const dist = Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) * 1000
      if (dist < 0.8) close.push(`${a.id}/${b.id}`)
    }
  }
  if (close.length > 0) {
    warnings.push(`Pins closer than 0.8 mm (wires can't pick them apart): ${listText(close)}.`)
  }
  if (draft.pins.length > 1 && !draft.pins.some((p) => p.type === 'gnd')) {
    warnings.push('The part has no ground pin. Add one (id "GND") unless that is intended.')
  }
  if (geometry.triangleCount > CUSTOM_PART_TRIANGLE_BUDGET * 0.8) {
    warnings.push(`The model is large (${geometry.triangleCount} triangles). Use fewer features.`)
  }

  const [w, h, d] = geometry.boundsM
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    triangleCount: geometry.triangleCount,
    sizeMm: [Math.round(w * 10000) / 10, Math.round(h * 10000) / 10, Math.round(d * 10000) / 10],
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export interface DraftPreview {
  mimeType: 'image/png'
  base64: string
  width: number
  height: number
  pins: { id: string; x: number; y: number }[]
}

/** A PNG of the draft's model with a dot on every pin (headless; same geometry the app builds). */
export function previewCustomPartDraft(
  draft: CustomPartDraftData,
  options: { width?: number; height?: number; yawDeg?: number; pitchDeg?: number } = {},
): DraftPreview {
  const { png, image } = renderSpecPng(buildSpecGeometry(draft.spec), options)
  return {
    mimeType: 'image/png',
    base64: bytesToBase64(png),
    width: image.width,
    height: image.height,
    pins: image.pins.map((p) => ({ id: p.id, x: p.x, y: p.y })),
  }
}

/** Everything the Part Builder's Save writes, for a draft. `modelGlb` comes from the scene package. */
export function draftToPackage(
  draft: CustomPartDraftData,
  extra: { modelGlb: Uint8Array | null; thumbnailPng: Uint8Array | null; now: string },
): CustomPartPackage {
  const manifest = partManifestSchema.parse(
    buildDraftManifest({
      ...draftToCheckInput(draft),
    }),
  )
  return {
    manifest,
    spec: draft.spec,
    meta: customPartMetaSchema.parse({
      origin: 'ai',
      verified: false,
      modelSource: 'spec',
      behaviour: draft.behaviour,
      createdAt: extra.now,
      updatedAt: extra.now,
      madeBy: draft.madeBy,
    }),
    modelGlb: extra.modelGlb,
    thumbnailPng: extra.thumbnailPng,
    behaviourScript: draft.behaviour.kind === 'script' ? (draft.behaviourScript ?? null) : null,
    sourceMd: buildSourceMd({
      name: draft.name,
      datasheet: draft.datasheet || null,
      madeBy: draft.madeBy,
      date: extra.now.slice(0, 10),
    }),
  }
}

/** Short guide and a small valid example for `get_part_spec_schema`. */
export const SPEC_GUIDE: readonly string[] = [
  'Units are millimetres. The board is centred on (0, 0): xMm runs along the width, yMm along the depth. Features sit on top of the board.',
  'Pins come from "header" (rows × cols, pitchMm) and "screw_terminal" features. Name them with pinIds, row by row; without pinIds they are "<featureId>_1", "<featureId>_2", …',
  'Other features (chip, usb, dc_jack, button, led, crystal, box, cylinder, label) are for looks only; they have no pins.',
  'For a microcontroller board set basedOn to its MCU twin ("uno" for ATmega328P/644 Uno-compatibles). Name its pins like the twin: D0–D13, A0–A5, 5V, 3V3, GND_1, VIN.',
  'A "button", "box" or "cylinder" feature is only a shape. To make it work, add a control with `spot` set to its feature id.',
  'Limits: board 3–300 mm, at most 200 features and 400 pins.',
]

export function specExample(): { input: Record<string, unknown> } {
  return {
    input: {
      name: 'Mini Uno',
      category: 'boards',
      basedOn: 'uno',
      spec: {
        body: { widthMm: 68, depthMm: 53, color: '#1f6f3f' },
        features: [
          {
            kind: 'header',
            id: 'digital',
            xMm: 0,
            yMm: -24,
            cols: 14,
            gender: 'female',
            pinIds: [
              'D0',
              'D1',
              'D2',
              'D3',
              'D4',
              'D5',
              'D6',
              'D7',
              'D8',
              'D9',
              'D10',
              'D11',
              'D12',
              'D13',
            ],
          },
          {
            kind: 'header',
            id: 'power',
            xMm: 0,
            yMm: 24,
            cols: 6,
            pinIds: ['5V', '3V3', 'GND_1', 'GND_2', 'VIN', 'A0'],
          },
          { kind: 'chip', id: 'mcu', xMm: 0, yMm: 0, package: 'dip', widthMm: 10, depthMm: 35 },
          { kind: 'usb', id: 'usb', xMm: -34, yMm: 0, type: 'b' },
        ],
      },
    },
  }
}

export function getSpecSchemaBundle(): {
  schema: Record<string, unknown>
  guide: string[]
  example: Record<string, unknown>
  pinTypes: string[]
} {
  return {
    schema: getPartSpecJsonSchema(),
    guide: [...SPEC_GUIDE],
    example: specExample().input,
    pinTypes: [...PART_PIN_TYPES],
  }
}
