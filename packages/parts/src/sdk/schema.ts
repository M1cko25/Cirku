import { findControlIssues, PART_CONTROL_LIMITS, partControlSchema } from './controls'
import { z } from 'zod'
import { getPropertyMeta, PROPERTY_META, type PropertyMeta } from '../propertyMeta'
import { resolveBreadboardHoleNet } from '../types'

export const PART_CATEGORIES = [
  'actuators',
  'basic',
  'boards',
  'displays',
  'drivers',
  'ics',
  'input',
  'lights',
  'network',
  'power',
  'prototyping',
  'sensors',
  'shields',
] as const

export const PART_FIDELITIES = [
  'logic-level',
  'behavioural',
  'cycle-accurate',
  'full-OS',
] as const

export const PART_PIN_TYPES = [
  'analog',
  'anchor',
  'digital',
  'ethernet',
  'gnd',
  'i2c',
  'nc',
  'onewire',
  'passive',
  'power',
  'pwm',
  'spi',
  'terminal',
  'uart',
] as const

export const PART_PIN_DIRECTIONS = [
  'input',
  'output',
  'bidirectional',
  'power',
  'ground',
  'passive',
  'nc',
] as const

export const partCategorySchema = z.enum(PART_CATEGORIES)
export const partFidelitySchema = z.enum(PART_FIDELITIES)
export const partPinTypeSchema = z.enum(PART_PIN_TYPES)
export const partPinDirectionSchema = z.enum(PART_PIN_DIRECTIONS)

export type PartCategory = z.infer<typeof partCategorySchema>
export type PartFidelity = z.infer<typeof partFidelitySchema>
export type PartPinType = z.infer<typeof partPinTypeSchema>
export type PartPinDirection = z.infer<typeof partPinDirectionSchema>

const finiteVec2Schema = z.tuple([z.number().finite(), z.number().finite()])
const finiteVec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])

/** Pin definition in a Part SDK v1 `part.json` manifest. */
export const partPinSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  type: partPinTypeSchema,
  voltage: z.number().finite().min(0).optional(),
  /** Optional electrical direction hint (used by ERC & Part SDK v1 behaviours). */
  direction: partPinDirectionSchema.optional(),
  /** Optional local 3D contact point in metres relative to the part seating origin. */
  position3d: finiteVec3Schema.optional(),
  /** Optional 2D symbol anchor position in SVG/mm coordinates. */
  position2d: finiteVec2Schema.optional(),
  /** Optional physical pin number on a numbered header (e.g. 1..40 on Raspberry Pi). */
  physical: z.number().int().positive().optional(),
})

/** Structured 3D model metadata (or a concise relative `.glb` path string). */
export const partModel3dMetaSchema = z.object({
  path: z.string().min(1),
  scale: z.number().finite().positive().optional(),
  /** Bounding box dimensions [width, height, depth] in metres. */
  boundsM: finiteVec3Schema.optional(),
  /** Named `anim_*` glTF nodes driven by part behaviour outputs. */
  animatedNodes: z.array(z.string().min(1)).optional(),
  /** Named `light_*` glTF nodes driven by LED/indicator brightness. */
  lightNodes: z.array(z.string().min(1)).optional(),
  /** Named `screen` glTF node for pixel/character displays. */
  screenNode: z.string().min(1).optional(),
  /** Named `sense_*` glTF nodes defining sensing origins/directions. */
  senseNodes: z.array(z.string().min(1)).optional(),
})

export const partModelFieldSchema = z.union([z.string().min(1), partModel3dMetaSchema])

/** Structured 2D wiring symbol metadata (or a concise relative `.svg` path string). */
export const partSymbol2dMetaSchema = z.object({
  path: z.string().min(1),
  widthMm: z.number().finite().positive().optional(),
  heightMm: z.number().finite().positive().optional(),
  /** Pin anchor positions in symbol SVG coordinates keyed by pin id. */
  pinAnchors: z.record(z.string(), finiteVec2Schema).optional(),
})

export const partSymbolFieldSchema = z.union([z.string().min(1), partSymbol2dMetaSchema])

const breadboardRailSegmentSchema = z
  .tuple([z.number().int().positive(), z.number().int().positive()])
  .refine(([start, end]) => start <= end, {
    message: 'Breadboard rail segment start must be <= end',
  })

export const breadboardRailConnectivitySchema = z.object({
  id: z.string().min(1),
  polarity: z.enum(['pos', 'neg']),
  holes: z.number().int().positive(),
  segments: z.array(breadboardRailSegmentSchema).optional(),
})

export const breadboardConnectivitySchema = z.object({
  kind: z.literal('breadboard'),
  columns: z.number().int().positive(),
  rowGroups: z.array(z.string().regex(/^[a-z]+$/)).min(1),
  rails: z.array(breadboardRailConnectivitySchema),
})

export const internalGroupsConnectivitySchema = z.object({
  kind: z.literal('groups'),
  groups: z.array(z.array(z.string().min(1)).min(2)).min(1),
})

export const partConnectivitySchema = z.discriminatedUnion('kind', [
  breadboardConnectivitySchema,
  internalGroupsConnectivitySchema,
])

/** Datasheet-style reference shown in the Parts panel and returned by `get_part_datasheet` (ADR-090). */
export const partInfoSchema = z.object({
  function: z.string().min(1),
  package: z.string().min(1).optional(),
  /** Physical pin number to pin id, in package order. */
  pinout: z
    .array(z.object({ pin: z.number().int().positive(), id: z.string().min(1), label: z.string().min(1) }))
    .optional(),
  truthTable: z
    .object({
      headers: z.array(z.string()),
      rows: z.array(z.array(z.union([z.string(), z.number()]))),
    })
    .optional(),
  notes: z.array(z.string()).optional(),
})

/** How an expansion board mounts on a host (9.10, ADR-091); see `PartMountSpec`. */
export const partMountSpecSchema = z.object({
  header: z.string().min(1),
  voltage: z.number().positive().optional(),
  headerPins: z.array(z.string().min(1)).min(1),
  pinMap: z.record(z.string(), z.string()).optional(),
  passThrough: z.boolean().optional(),
  uses: z.record(z.string(), z.string()).optional(),
  shares: z.array(z.string().min(1)).optional(),
  hostPowered: z.boolean().optional(),
  ribbon: z.boolean().optional(),
})

/** Camera module: the sensor id (see `CAMERA_SENSORS`) and the lens pose on the part (9.1, ADR-095). */
export const partCameraSpecSchema = z.object({
  sensor: z.string().min(1),
  lens: z.object({
    position: finiteVec3Schema,
    direction: finiteVec3Schema,
    up: finiteVec3Schema.optional(),
  }),
})

/** Formal Part SDK v1 Zod schema for `part.json` manifests. */
export const partManifestSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Part id must be lowercase alphanumeric, "_" or "-"'),
    name: z.string().min(1),
    category: partCategorySchema,
    fidelity: partFidelitySchema,
    description: z.string().min(1).optional(),
    limits: z.array(z.string().min(1)).min(1).optional(),
    info: partInfoSchema.optional(),
    properties: z.record(z.string(), z.unknown()).optional(),
    connectivity: partConnectivitySchema.optional(),
    mount: partMountSpecSchema.optional(),
    camera: partCameraSpecSchema.optional(),
    /** Hands-on controls of a user-built part (Custom Controls v1, ADR-099). */
    controls: z.array(partControlSchema).max(PART_CONTROL_LIMITS.maxControls).optional(),
    pins: z.array(partPinSchema),
    model: partModelFieldSchema.optional(),
    thumbnail: z.string().min(1).nullable().optional(),
    symbol: partSymbolFieldSchema.nullable().optional(),
    datasheet: z.string().url().nullable().optional(),
    /** Optional behaviour module identifier (Part SDK v1). */
    behaviour: z.string().min(1).optional(),
  })
  .superRefine((manifest, ctx) => {
    const seenPins = new Set<string>()
    for (let i = 0; i < manifest.pins.length; i++) {
      const pin = manifest.pins[i]!
      if (seenPins.has(pin.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['pins', i, 'id'],
          message: `Duplicate pin id "${pin.id}" in part "${manifest.id}"`,
        })
      }
      seenPins.add(pin.id)
    }

    for (const message of findControlIssues(manifest.controls ?? [], seenPins)) {
      ctx.addIssue({ code: 'custom', path: ['controls'], message })
    }

    if (manifest.mount) {
      for (const pinId of [
        ...manifest.mount.headerPins,
        ...Object.keys(manifest.mount.pinMap ?? {}),
        ...Object.keys(manifest.mount.uses ?? {}),
        ...(manifest.mount.shares ?? []),
      ]) {
        if (!seenPins.has(pinId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['mount'],
            message: `Mount references unknown pin "${pinId}" in part "${manifest.id}"`,
          })
        }
      }
    }

    if (manifest.connectivity?.kind === 'breadboard') {
      for (let i = 0; i < manifest.pins.length; i++) {
        const pin = manifest.pins[i]!
        const isHeaderPin = manifest.mount?.headerPins.includes(pin.id) === true
        if (!isHeaderPin && resolveBreadboardHoleNet(manifest.connectivity, pin.id) === null) {
          ctx.addIssue({
            code: 'custom',
            path: ['pins', i, 'id'],
            message: `Breadboard pin "${pin.id}" is outside the declared connectivity grid of "${manifest.id}"`,
          })
        }
      }
    } else if (manifest.connectivity?.kind === 'groups') {
      for (let g = 0; g < manifest.connectivity.groups.length; g++) {
        const group = manifest.connectivity.groups[g]!
        for (let p = 0; p < group.length; p++) {
          const pinId = group[p]!
          if (!seenPins.has(pinId)) {
            ctx.addIssue({
              code: 'custom',
              path: ['connectivity', 'groups', g, p],
              message: `Connectivity group references unknown pin "${pinId}" in part "${manifest.id}"`,
            })
          }
        }
      }
    }
  })

export type PartInfo = z.infer<typeof partInfoSchema>
export type ValidatedPartManifest = z.infer<typeof partManifestSchema>
export type PartModel3dMeta = z.infer<typeof partModel3dMetaSchema>
export type PartSymbol2dMeta = z.infer<typeof partSymbol2dMetaSchema>

/** Resolve the 1.7 `PropertyMeta` descriptor for every property defined on a manifest. */
export function resolvePartPropertiesMeta(
  manifest: Pick<ValidatedPartManifest, 'properties'>,
): Record<string, PropertyMeta> {
  const result: Record<string, PropertyMeta> = {}
  for (const [key, defaultValue] of Object.entries(manifest.properties ?? {})) {
    result[key] = getPropertyMeta(key, defaultValue)
  }
  return result
}

export type PartManifestValidationResult =
  | {
      readonly ok: true
      readonly manifest: ValidatedPartManifest
      readonly propertyMeta: Readonly<Record<string, PropertyMeta>>
      /** Property keys not yet registered in `PROPERTY_META` (they still fall back safely to read-only). */
      readonly unregisteredPropertyKeys: readonly string[]
    }
  | {
      readonly ok: false
      readonly issues: readonly string[]
    }

/** Validate a raw `part.json` object against Part SDK v1 and resolve its `PropertyMeta` bindings. */
export function validatePartManifest(raw: unknown): PartManifestValidationResult {
  const parsed = partManifestSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) =>
        i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message,
      ),
    }
  }
  const manifest = parsed.data
  const propertyMeta = resolvePartPropertiesMeta(manifest)
  const unregisteredPropertyKeys = Object.keys(manifest.properties ?? {}).filter(
    (k) => !Object.hasOwn(PROPERTY_META, k),
  )
  return {
    ok: true,
    manifest,
    propertyMeta,
    unregisteredPropertyKeys,
  }
}

/** Extract the relative model `.glb` path from a manifest's `model` field. */
export function getManifestModelPath(
  manifest: Pick<ValidatedPartManifest, 'model'>,
): string | null {
  if (!manifest.model) return null
  return typeof manifest.model === 'string' ? manifest.model : manifest.model.path
}

/** Extract the relative 2D symbol `.svg` path from a manifest's `symbol` field. */
export function getManifestSymbolPath(
  manifest: Pick<ValidatedPartManifest, 'symbol'>,
): string | null {
  if (!manifest.symbol) return null
  return typeof manifest.symbol === 'string' ? manifest.symbol : manifest.symbol.path
}
