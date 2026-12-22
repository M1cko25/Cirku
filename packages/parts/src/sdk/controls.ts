import { z } from 'zod'

/**
 * Hands-on controls of a user-built part (Custom Controls v1, ADR-099): what a person presses,
 * slides, types or taps while the simulation runs. They live in the part's `part.json`, so they
 * travel with `.cirkupart` files, projects and shares. Pure data and pure functions only.
 */

export const PART_CONTROL_LIMITS = {
  maxControls: 32,
  maxTextLength: 200,
  maxObjects: 32,
  maxVoltage: 50,
} as const

export const PART_CONTROL_KINDS = ['button', 'switch', 'slider', 'number', 'text', 'tap'] as const
export type PartControlKind = (typeof PART_CONTROL_KINDS)[number]

/** Property of a placed part that holds its own start values (`{ level: 40 }`). */
export const CONTROL_VALUES_PROPERTY = 'control_values'

/** A press lasts at least this long in simulated time, so a quick click is never missed. */
export const MIN_CONTROL_PRESS_NS = 50_000_000n
/** How long one Tap keeps the object on the part (simulated time). */
export const CONTROL_TAP_MS = 1000

const finite = z.number().finite()

/** Where a control is on the 3D model. Positions are in the part's own space (metres). */
export const partControlSpotSchema = z.object({
  position: z.tuple([finite, finite, finite]),
  /** Clickable width and depth in mm. */
  sizeMm: z.tuple([finite.positive().max(500), finite.positive().max(500)]),
  rotationDeg: finite.default(0),
  /** The board item it sits on (parts built in the Part Builder); absent = a spot on an own model. */
  featureId: z.string().min(1).optional(),
})

const base = {
  id: z
    .string()
    .regex(
      /^[A-Za-z_][A-Za-z0-9_]{0,31}$/,
      'use letters, digits and _ (start with a letter, at most 32)',
    ),
  label: z.string().trim().min(1).max(40),
}

const toScript = z.object({ kind: z.literal('script') })
const contactAction = z
  .discriminatedUnion('kind', [
    toScript,
    z.object({
      kind: z.literal('connect_pins'),
      pins: z.tuple([z.string().min(1), z.string().min(1)]),
    }),
  ])
  .default({ kind: 'script' })
const volts = finite.min(0).max(PART_CONTROL_LIMITS.maxVoltage)
const sliderAction = z
  .discriminatedUnion('kind', [
    toScript,
    z.object({
      kind: z.literal('set_voltage'),
      pin: z.string().min(1),
      atMin: volts,
      atMax: volts,
    }),
  ])
  .default({ kind: 'script' })

const unit = z.string().max(12).optional()

/** Every kind of control; `place` is how button, switch, slider and tap say where they are on the model. */
function controlUnion<P extends z.ZodType>(place: P) {
  return z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('button'),
    ...base,
    action: contactAction,
    spot: place,
  }),
  z.object({
    kind: z.literal('switch'),
    ...base,
    start: z.boolean().default(false),
    action: contactAction,
    spot: place,
  }),
  z.object({
    kind: z.literal('slider'),
    ...base,
    min: finite,
    max: finite,
    step: finite.positive().default(1),
    unit,
    start: finite,
    springBack: z.boolean().default(false),
    action: sliderAction,
    spot: place,
  }),
  z.object({
    kind: z.literal('number'),
    ...base,
    min: finite,
    max: finite,
    step: finite.positive().default(1),
    unit,
    start: finite,
  }),
  z.object({
    kind: z.literal('text'),
    ...base,
    start: z.string().max(PART_CONTROL_LIMITS.maxTextLength).default(''),
    maxLength: z.number().int().min(1).max(PART_CONTROL_LIMITS.maxTextLength).default(40),
  }),
  z.object({
    kind: z.literal('tap'),
    ...base,
    objects: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(40),
          value: z.union([finite, z.string().max(PART_CONTROL_LIMITS.maxTextLength)]),
        }),
      )
      .min(1)
      .max(PART_CONTROL_LIMITS.maxObjects),
    spot: place,
  }),
])
}

export const partControlSchema = controlUnion(partControlSpotSchema.optional())

/**
 * Controls as an outside AI writes them: `spot` is just the id of the board item people click.
 */
export const partControlInputSchema = controlUnion(
  z
    .string()
    .min(1)
    .optional()
    .describe('Id of the spec feature people click in 3D, e.g. "btn1". Leave out: inspector only.'),
)
export type PartControlInput = z.infer<typeof partControlInputSchema>

export type PartControl = z.infer<typeof partControlSchema>
export type PartControlSpot = z.infer<typeof partControlSpotSchema>
export type PartControlOf<K extends PartControlKind> = Extract<PartControl, { kind: K }>
/**
 * What a control is set to. For `tap` it is the name of the object on the part (`null` = nothing);
 * the script gets that object's value (see `controlScriptValue`).
 */
export type PartControlValue = boolean | number | string | null
export type PartControlValues = Readonly<Record<string, PartControlValue>>

/** Problems between controls, or between a control and its pins. Empty = fine. */
export function findControlIssues(
  controls: readonly PartControl[],
  pinIds: ReadonlySet<string>,
): string[] {
  const issues: string[] = []
  const seen = new Set<string>()
  const dupes = new Set<string>()
  const voltagePins = new Map<string, string>()
  for (const c of controls) {
    if (seen.has(c.id)) dupes.add(c.id)
    seen.add(c.id)
  }
  for (const id of dupes) issues.push(`Two controls use the id "${id}"`)
  for (const c of controls) {
    const who = `${CONTROL_KIND_LABEL[c.kind]} "${c.id}"`
    if (c.kind === 'slider' || c.kind === 'number') {
      if (c.min >= c.max) issues.push(`${who}: min must be below max`)
      else if (c.start < c.min || c.start > c.max) {
        issues.push(`${who}: the start value must be between ${c.min} and ${c.max}`)
      }
    }
    if (c.kind === 'text' && c.start.length > c.maxLength) {
      issues.push(`${who}: the start text is longer than ${c.maxLength} characters`)
    }
    if (c.kind === 'tap') {
      const names = c.objects.map((o) => o.name)
      if (new Set(names).size !== names.length) {
        issues.push(`${who}: two objects have the same name`)
      }
    }
    if ((c.kind === 'button' || c.kind === 'switch') && c.action.kind === 'connect_pins') {
      const [a, b] = c.action.pins
      for (const pin of new Set([a, b])) {
        if (!pinIds.has(pin)) issues.push(`${who} connects pin "${pin}", which doesn't exist`)
      }
      if (a === b) issues.push(`${who} must connect two different pins`)
    }
    if (c.kind === 'slider' && c.action.kind === 'set_voltage') {
      const { pin } = c.action
      if (!pinIds.has(pin)) issues.push(`${who} sets pin "${pin}", which doesn't exist`)
      const other = voltagePins.get(pin)
      if (other) issues.push(`Sliders "${other}" and "${c.id}" both set the voltage of pin "${pin}"`)
      else voltagePins.set(pin, c.id)
    }
  }
  return issues
}

export const CONTROL_KIND_LABEL: Readonly<Record<PartControlKind, string>> = {
  button: 'Button',
  switch: 'Switch',
  slider: 'Slider',
  number: 'Number',
  text: 'Text',
  tap: 'Tap an object',
}

/** True when the control only makes sense with a behaviour script that reads it. */
export function controlNeedsScript(control: PartControl): boolean {
  return !('action' in control) || control.action.kind === 'script'
}

/** The value a control has before anyone touches it. */
export function controlStartValue(control: PartControl): PartControlValue {
  switch (control.kind) {
    case 'button':
      return false
    case 'tap':
      return null
    default:
      return control.start
  }
}

/** Clean a value for a control (clamped, on its step). `undefined` = not a value for this control. */
export function normaliseControlValue(
  control: PartControl,
  value: unknown,
): PartControlValue | undefined {
  switch (control.kind) {
    case 'button':
    case 'switch':
      return typeof value === 'boolean' ? value : undefined
    case 'slider':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
      const clamped = Math.min(control.max, Math.max(control.min, value))
      const steps = Math.round((clamped - control.min) / control.step)
      const snapped = Number((control.min + steps * control.step).toPrecision(12))
      // The top of the range stays reachable when it is not a whole number of steps away.
      return clamped === control.max || snapped > control.max ? control.max : snapped
    }
    case 'text':
      return typeof value === 'string' ? value.slice(0, control.maxLength) : undefined
    case 'tap':
      if (value === null) return null
      return control.objects.some((o) => o.name === value) ? (value as string) : undefined
  }
}

/** Start values of a placed part: the maker's, then the ones saved on the part itself. */
export function initialControlValues(
  controls: readonly PartControl[] | undefined,
  partProperties?: Readonly<Record<string, unknown>>,
): Record<string, PartControlValue> {
  const raw = partProperties?.[CONTROL_VALUES_PROPERTY]
  const saved =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: Record<string, PartControlValue> = {}
  for (const c of controls ?? []) {
    const own =
      c.kind === 'button' || c.kind === 'tap' || !Object.hasOwn(saved, c.id)
        ? undefined
        : normaliseControlValue(c, saved[c.id])
    out[c.id] = own ?? controlStartValue(c)
  }
  return out
}

/** What a behaviour script reads as `inputs.controls`. */
export function controlScriptValues(
  controls: readonly PartControl[],
  values: PartControlValues,
): Record<string, PartControlValue> {
  const out: Record<string, PartControlValue> = {}
  for (const c of controls) {
    const v = values[c.id] ?? controlStartValue(c)
    out[c.id] = c.kind === 'tap' ? (c.objects.find((o) => o.name === v)?.value ?? null) : v
  }
  return out
}

/** Pin pairs that pressed buttons and switched-on switches connect right now. */
export function controlPinPairs(
  controls: readonly PartControl[],
  values: PartControlValues,
): (readonly [string, string])[] {
  const out: (readonly [string, string])[] = []
  for (const c of controls) {
    if (c.kind !== 'button' && c.kind !== 'switch') continue
    if (c.action.kind === 'connect_pins' && values[c.id] === true) out.push(c.action.pins)
  }
  return out
}

/** Voltages that sliders put on pins right now. */
export function controlVoltages(
  controls: readonly PartControl[],
  values: PartControlValues,
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const c of controls) {
    if (c.kind !== 'slider' || c.action.kind !== 'set_voltage') continue
    const v = values[c.id]
    const at = typeof v === 'number' ? v : c.start
    const t = c.max > c.min ? (at - c.min) / (c.max - c.min) : 0
    const { pin, atMin, atMax } = c.action
    out[pin] = atMin + (atMax - atMin) * Math.min(1, Math.max(0, t))
  }
  return out
}

/** The control whose spot is at `point` (part space, metres), nearest first; `null` = none. */
export function findControlAtPoint(
  controls: readonly PartControl[],
  point: readonly [number, number, number],
): PartControl | null {
  let best: PartControl | null = null
  let bestDist = Infinity
  for (const c of controls) {
    const spot = 'spot' in c ? c.spot : undefined
    if (!spot) continue
    const dx = (point[0] - spot.position[0]) * 1000
    const dy = (point[1] - spot.position[1]) * 1000
    const dz = (point[2] - spot.position[2]) * 1000
    let dist: number
    if (spot.featureId === undefined) {
      dist = Math.hypot(dx, dy, dz)
      if (dist > Math.max(...spot.sizeMm) / 2) continue
    } else {
      // Three.js turns +X towards -Z for a positive angle about Y; undo that turn.
      const rad = (spot.rotationDeg * Math.PI) / 180
      const lx = dx * Math.cos(rad) - dz * Math.sin(rad)
      const lz = dx * Math.sin(rad) + dz * Math.cos(rad)
      const slack = 0.3
      if (Math.abs(lx) > spot.sizeMm[0] / 2 + slack) continue
      if (Math.abs(lz) > spot.sizeMm[1] / 2 + slack) continue
      dist = Math.hypot(dx, dz)
    }
    if (dist < bestDist) {
      bestDist = dist
      best = c
    }
  }
  return best
}

/** Kinds that people can also work on the 3D model. */
export function controlHasSpot(
  control: PartControl,
): control is PartControlOf<'button' | 'switch' | 'slider' | 'tap'> {
  return control.kind !== 'number' && control.kind !== 'text'
}

/** Library input parts with live controls of their own; a copy "based on" one keeps them. */
export const LIVE_CONTROL_PART_IDS: readonly string[] = [
  'button_6x6',
  'button_12x12',
  'pot_rotary_10k',
  'pot_trimmer_10k',
  'switch_toggle',
  'switch_slide',
  'dip_switch_4',
  'touch_ttp223',
  'keypad_4x4',
  'ir_remote_21',
]

/** Shapes of the library input parts whose live controls a copy inherits (section D). */
const COPY_HINTS: readonly (readonly [string, (p: Record<string, unknown>) => boolean])[] = [
  ['keypad_4x4', (p) => Array.isArray(p.layout) && Array.isArray(p.rows) && Array.isArray(p.cols)],
  ['dip_switch_4', (p) => Array.isArray(p.switch_pairs)],
  ['button_6x6', (p) => Array.isArray(p.internal_pairs) && 'bounce_ms' in p],
  ['switch_toggle', (p) => !!p.positions && typeof p.positions === 'object'],
  ['pot_rotary_10k', (p) => 'taper' in p && 'angle_deg' in p],
]

/**
 * The library part whose live controls a part has: itself, or for a custom part the one it is
 * "based on". Copies of passive input parts made before v1.0.2 did not record that, so they are
 * recognised by the properties they copied.
 */
export function controlSourcePartId(
  partId: string,
  manifest?: { behaviour?: string; properties?: Record<string, unknown> } | null,
): string {
  if (!partId.startsWith('custom_') || !manifest) return partId
  if (manifest.behaviour?.startsWith('based_on:')) {
    return manifest.behaviour.slice('based_on:'.length)
  }
  if (manifest.behaviour) return partId
  const props = manifest.properties ?? {}
  return COPY_HINTS.find(([, match]) => match(props))?.[0] ?? partId
}
