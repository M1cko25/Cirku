import { z } from 'zod'

/**
 * `spec.json` geometry DSL v1 (3D Asset Plan section 7.2).
 *
 * One parameter set for every family a custom part can use. The in-app Part Builder turns a spec into
 * a GLB in a worker; the Blender family scripts can read the same JSON Schema
 * (`getPartSpecJsonSchema()`), so AI-made parts look like the library ones.
 *
 * Units: millimetres. Board origin is the centre of the board outline; `xMm` runs along the board
 * width (3D +X), `yMm` along its depth (3D +Z). The board bottom sits on Y = 0.
 */
export const PART_SPEC_VERSION = 1

/** Hard size limits that keep AI-written specs sane (validation before use, 3D Asset Plan 7.6). */
export const PART_SPEC_LIMITS = {
  maxBoardMm: 300,
  minBoardMm: 3,
  maxFeatures: 200,
  maxPins: 400,
  maxHoles: 32,
  maxFeatureMm: 200,
} as const

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour must look like #1f6f3f')
const coord = z.number().finite().min(-PART_SPEC_LIMITS.maxBoardMm).max(PART_SPEC_LIMITS.maxBoardMm)
const featureSize = z.number().finite().positive().max(PART_SPEC_LIMITS.maxFeatureMm)
const rotation = z.number().finite().min(-360).max(360).default(0)
const featureId = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, digits, "_" or "-"')
const pinId = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_.+-]+$/, 'Pin ids use letters, digits, "_", ".", "+" or "-"')

export const specHoleSchema = z.object({
  xMm: coord,
  yMm: coord,
  diameterMm: z.number().finite().positive().max(20),
})

export const specBodySchema = z.object({
  kind: z.literal('pcb').default('pcb'),
  widthMm: z.number().finite().min(PART_SPEC_LIMITS.minBoardMm).max(PART_SPEC_LIMITS.maxBoardMm),
  depthMm: z.number().finite().min(PART_SPEC_LIMITS.minBoardMm).max(PART_SPEC_LIMITS.maxBoardMm),
  thicknessMm: z.number().finite().min(0.4).max(10).default(1.6),
  color: hexColor.default('#1f6f3f'),
  cornerRadiusMm: z.number().finite().min(0).max(30).default(0),
  holes: z.array(specHoleSchema).max(PART_SPEC_LIMITS.maxHoles).default([]),
})

const placed = {
  id: featureId,
  xMm: coord,
  yMm: coord,
  rotationDeg: rotation,
}

export const specHeaderSchema = z.object({
  kind: z.literal('header'),
  ...placed,
  rows: z.number().int().min(1).max(4).default(1),
  cols: z.number().int().min(1).max(60),
  pitchMm: z.number().finite().min(1).max(10).default(2.54),
  gender: z.enum(['male', 'female']).default('female'),
  /** Explicit pin ids, row by row. Missing entries default to `<id>_<n>` (1-based). */
  pinIds: z.array(pinId).optional(),
})

export const specChipSchema = z.object({
  kind: z.literal('chip'),
  ...placed,
  package: z.enum(['dip', 'soic', 'qfp', 'qfn']).default('qfp'),
  widthMm: featureSize,
  depthMm: featureSize,
  heightMm: featureSize.optional(),
  label: z.string().max(40).optional(),
})

export const specUsbSchema = z.object({
  kind: z.literal('usb'),
  ...placed,
  type: z.enum(['micro', 'mini', 'c', 'b']).default('micro'),
})

export const specDcJackSchema = z.object({ kind: z.literal('dc_jack'), ...placed })

export const specButtonSchema = z.object({
  kind: z.literal('button'),
  ...placed,
  sizeMm: z.number().finite().min(2).max(20).default(6),
})

/** A potentiometer: a small screw trimmer, or a knob. Sliders placed on it turn it in 3D. */
export const specPotentiometerSchema = z.object({
  kind: z.literal('potentiometer'),
  ...placed,
  style: z.enum(['screw', 'knob']).default('screw'),
  sizeMm: z.number().finite().min(3).max(30).default(6.5),
})

export const specLedSchema = z.object({
  kind: z.literal('led'),
  ...placed,
  color: hexColor.default('#ff2a2a'),
  sizeMm: z.number().finite().min(0.8).max(10).default(1.6),
})

export const specCrystalSchema = z.object({ kind: z.literal('crystal'), ...placed })

export const specScrewTerminalSchema = z.object({
  kind: z.literal('screw_terminal'),
  ...placed,
  count: z.number().int().min(2).max(12).default(2),
  pitchMm: z.number().finite().min(2.5).max(10).default(5.08),
  pinIds: z.array(pinId).optional(),
})

export const specBoxSchema = z.object({
  kind: z.literal('box'),
  ...placed,
  /** Elevation of the bottom face above the board top. */
  zMm: z.number().finite().min(-50).max(200).default(0),
  widthMm: featureSize,
  depthMm: featureSize,
  heightMm: featureSize,
  color: hexColor.default('#2b2b2b'),
})

export const specCylinderSchema = z.object({
  kind: z.literal('cylinder'),
  ...placed,
  zMm: z.number().finite().min(-50).max(200).default(0),
  diameterMm: featureSize,
  heightMm: featureSize,
  color: hexColor.default('#9a9a9a'),
})

export const specLabelSchema = z.object({
  kind: z.literal('label'),
  ...placed,
  text: z.string().min(1).max(40),
  sizeMm: z.number().finite().min(0.5).max(20).default(1.5),
  color: hexColor.default('#f4f4f4'),
})

export const specFeatureSchema = z.discriminatedUnion('kind', [
  specHeaderSchema,
  specChipSchema,
  specUsbSchema,
  specDcJackSchema,
  specButtonSchema,
  specPotentiometerSchema,
  specLedSchema,
  specCrystalSchema,
  specScrewTerminalSchema,
  specBoxSchema,
  specCylinderSchema,
  specLabelSchema,
])

export const SPEC_FEATURE_KINDS = [
  'header',
  'chip',
  'usb',
  'dc_jack',
  'button',
  'potentiometer',
  'led',
  'crystal',
  'screw_terminal',
  'box',
  'cylinder',
  'label',
] as const

export const partSpecSchema = z
  .object({
    specVersion: z.literal(PART_SPEC_VERSION).default(PART_SPEC_VERSION),
    body: specBodySchema,
    features: z.array(specFeatureSchema).max(PART_SPEC_LIMITS.maxFeatures).default([]),
  })
  .superRefine((spec, ctx) => {
    const ids = new Set<string>()
    spec.features.forEach((f, i) => {
      if (ids.has(f.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['features', i, 'id'],
          message: `Two parts on the board use the id "${f.id}"`,
        })
      }
      ids.add(f.id)
      if ((f.kind === 'header' || f.kind === 'screw_terminal') && f.pinIds) {
        const count = f.kind === 'header' ? f.rows * f.cols : f.count
        if (f.pinIds.length > count) {
          ctx.addIssue({
            code: 'custom',
            path: ['features', i, 'pinIds'],
            message: `"${f.id}" lists ${f.pinIds.length} pin ids but has only ${count} pins`,
          })
        }
      }
    })
  })

export type PartSpec = z.infer<typeof partSpecSchema>
export type PartSpecInput = z.input<typeof partSpecSchema>
export type SpecBody = z.infer<typeof specBodySchema>
export type SpecFeature = z.infer<typeof specFeatureSchema>
export type SpecFeatureKind = SpecFeature['kind']
export type SpecHole = z.infer<typeof specHoleSchema>

export type PartSpecParseResult =
  | { readonly ok: true; readonly spec: PartSpec }
  | { readonly ok: false; readonly issues: readonly string[] }

/** Parse a raw `spec.json` object (defaults filled in) or return readable issues. */
export function parsePartSpec(raw: unknown): PartSpecParseResult {
  const parsed = partSpecSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) =>
        i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message,
      ),
    }
  }
  return { ok: true, spec: parsed.data }
}

/** JSON Schema of `spec.json` for AI tools and the Blender family scripts (one shared parameter set). */
export function getPartSpecJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(partSpecSchema, { io: 'input' }) as Record<string, unknown>
}

/** A blank 50 × 30 mm green board with no parts on it. */
export function createBlankPartSpec(): PartSpec {
  return partSpecSchema.parse({
    body: { widthMm: 50, depthMm: 30 },
    features: [],
  })
}

/** Default dimensions for a new feature of `kind` (used by "add header / chip / …" in the builder). */
export function createDefaultSpecFeature(kind: SpecFeatureKind, id: string): SpecFeature {
  const base = { id, xMm: 0, yMm: 0, rotationDeg: 0 }
  switch (kind) {
    case 'header':
      return specHeaderSchema.parse({ kind, ...base, cols: 4 })
    case 'chip':
      return specChipSchema.parse({ kind, ...base, widthMm: 7, depthMm: 7 })
    case 'usb':
      return specUsbSchema.parse({ kind, ...base })
    case 'dc_jack':
      return specDcJackSchema.parse({ kind, ...base })
    case 'button':
      return specButtonSchema.parse({ kind, ...base })
    case 'potentiometer':
      return specPotentiometerSchema.parse({ kind, ...base })
    case 'led':
      return specLedSchema.parse({ kind, ...base })
    case 'crystal':
      return specCrystalSchema.parse({ kind, ...base })
    case 'screw_terminal':
      return specScrewTerminalSchema.parse({ kind, ...base })
    case 'box':
      return specBoxSchema.parse({ kind, ...base, widthMm: 5, depthMm: 5, heightMm: 3 })
    case 'cylinder':
      return specCylinderSchema.parse({ kind, ...base, diameterMm: 5, heightMm: 5 })
    case 'label':
      return specLabelSchema.parse({ kind, ...base, text: 'LABEL' })
  }
}
