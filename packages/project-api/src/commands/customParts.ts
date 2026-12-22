import { z } from 'zod'
import { CommandError, defineHostCommand, type ProjectHost } from '../command'
import {
  createCustomPartDraft,
  customPartInputSchema,
  describeBehaviour,
  getSpecSchemaBundle,
  previewCustomPartDraft,
  validateCustomPartDraft,
  type CustomPartDraftData,
} from '../customParts'

const partId = z
  .string()
  .min(1)
  .describe('The partId create_custom_part returned (custom_<name>_<hash>).')

const pinOut = z.object({
  id: z.string(),
  label: z.string(),
  type: z.string(),
  voltage: z.number().optional(),
})

const reportSchema = z.object({
  partId: z.string(),
  name: z.string(),
  category: z.string(),
  behaviour: z.string(),
  pins: z.array(pinOut),
  sizeMm: z.tuple([z.number(), z.number(), z.number()]),
  triangleCount: z.number().int(),
  controls: z.array(z.object({ id: z.string(), kind: z.string(), label: z.string() })),
  valid: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  script: z
    .object({
      lines: z.number().int(),
      test: z.enum(['passed', 'failed', 'untested']),
      message: z.string().optional(),
      reads: z.array(z.string()),
      controls: z.array(z.string()),
      drives: z.array(z.object({ pin: z.string(), value: z.string() })),
    })
    .optional(),
  next: z.string(),
})
type Report = z.infer<typeof reportSchema>

function draftOrThrow(host: ProjectHost, id: string): CustomPartDraftData {
  const draft = host.getCustomPartDraft(id)
  if (!draft) {
    throw new CommandError(
      `No part draft "${id}". Call create_custom_part first and use the partId it returns.`,
    )
  }
  return draft
}

function scriptReport(draft: CustomPartDraftData): NonNullable<Report['script']> {
  const t = draft.scriptTest
  return {
    lines: (draft.behaviourScript ?? '').split('\n').length,
    test: t ? (t.ok ? 'passed' : 'failed') : 'untested',
    ...(t && !t.ok ? { message: t.message } : {}),
    reads: t?.ok ? t.reads : [],
    controls: t?.ok ? (t.controls ?? []) : [],
    drives: t?.ok ? t.drives : [],
  }
}

function report(host: ProjectHost, draft: CustomPartDraftData): Report {
  const v = validateCustomPartDraft(draft, host.partLibrary())
  return {
    partId: draft.partId,
    name: draft.name,
    category: draft.category,
    behaviour: describeBehaviour(draft.behaviour),
    ...(draft.behaviourScript !== undefined ? { script: scriptReport(draft) } : {}),
    pins: draft.pins.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      ...(p.voltage !== undefined ? { voltage: p.voltage } : {}),
    })),
    controls: draft.controls.map((c) => ({ id: c.id, kind: c.kind, label: c.label })),
    sizeMm: v.sizeMm,
    triangleCount: v.triangleCount,
    valid: v.ok,
    errors: v.errors,
    warnings: v.warnings,
    next: v.ok
      ? 'Valid. Check it with preview_custom_part, then save_custom_part_local to put it in My parts.'
      : 'Fix the errors: change the spec or pins and call create_custom_part again with the same name (it replaces this draft).',
  }
}

const draftBase = { mutates: false, readOnly: true, costly: false } as const

export const getPartSpecSchema = defineHostCommand({
  name: 'get_part_spec_schema',
  description:
    'The JSON Schema of the custom part spec (board shape, headers, chips, ...), a short guide and a small valid example. Read it before create_custom_part.',
  group: 'inspect',
  ...draftBase,
  input: z.object({}),
  output: z.object({
    schema: z.record(z.string(), z.unknown()),
    guide: z.array(z.string()),
    example: z.record(z.string(), z.unknown()),
    pinTypes: z.array(z.string()),
  }),
  execute: () => getSpecSchemaBundle(),
})

export const createCustomPart = defineHostCommand({
  name: 'create_custom_part',
  description:
    'Make a custom part (a board, sensor or module the library lacks) from a spec: checks it and keeps it as a draft for this session. Nothing is saved yet. Returns partId, the pins, and any errors to fix; calling again with the same name replaces the draft. To give it a live behaviour you can pass `script` (JavaScript, sandboxed, test-run here; fix any error it reports and call again). To let people press, slide, type or tap something on the part while it runs, pass `controls`; then work them with trigger_event kind "set_control". For a board, set basedOn to the MCU twin (e.g. "uno" for a gizDuino) so sketches compile and run on it.',
  group: 'build',
  ...draftBase,
  input: customPartInputSchema,
  output: reportSchema,
  async execute(host, input) {
    const made = createCustomPartDraft(input, host.partLibrary())
    if (!made.ok) {
      throw new CommandError(`The part can't be created:\n- ${made.errors.join('\n- ')}`)
    }
    // A script is test-run in the sandbox before it can be saved; a failure is reported, not thrown.
    if (made.draft.behaviourScript !== undefined) {
      const result = await host.testBehaviourScript(
        made.draft.behaviourScript,
        made.draft.pins.map((p) => p.id),
        made.draft.controls,
      )
      made.draft.scriptTest = result.ok
        ? {
            ok: true,
            reads: [...result.reads],
            controls: [...(result.controls ?? [])],
            drives: result.drives.map((d) => ({ ...d })),
          }
        : { ok: false, message: result.message }
    }
    host.putCustomPartDraft(made.draft)
    return report(host, made.draft)
  },
})

export const validateCustomPart = defineHostCommand({
  name: 'validate_custom_part',
  description:
    'Check a part draft the way the Part Builder does before Save: spec limits, pin ids, voltages, overlaps, the "based on" pins, size. Errors block saving; warnings are worth a look. Each message says what to change.',
  group: 'build',
  ...draftBase,
  input: z.object({ partId }),
  output: reportSchema,
  execute: (host, { partId }) => report(host, draftOrThrow(host, partId)),
})

export const previewCustomPart = defineHostCommand({
  name: 'preview_custom_part',
  description:
    'A PNG picture of the draft 3D model with a yellow dot on every pin (turntable angle with yawDeg). Look at it to check the layout before saving.',
  group: 'build',
  ...draftBase,
  input: z.object({
    partId,
    yawDeg: z.number().min(-360).max(360).default(30),
    pitchDeg: z.number().min(0).max(90).default(38),
    width: z.number().int().min(120).max(1024).default(480),
    height: z.number().int().min(90).max(1024).default(330),
  }),
  output: z.object({
    mimeType: z.string(),
    base64: z.string(),
    width: z.number().int(),
    height: z.number().int(),
    pins: z.array(z.object({ id: z.string(), x: z.number(), y: z.number() })),
  }),
  execute(host, { partId, ...view }) {
    return previewCustomPartDraft(draftOrThrow(host, partId), view)
  },
})

export const saveCustomPartLocal = defineHostCommand({
  name: 'save_custom_part_local',
  description:
    'Save a valid part draft to the user\'s My parts on this PC (the same place the Part Builder saves to), marked "AI-made, unverified". Nothing is uploaded. After this the part id can be used with add_part / add_device. Saving a draft with the name of an existing part replaces it.',
  group: 'build',
  readOnly: false,
  costly: false,
  input: z.object({ partId }),
  output: z.object({
    partId: z.string(),
    name: z.string(),
    replaced: z.boolean(),
    message: z.string(),
  }),
  async execute(host, { partId }) {
    const draft = draftOrThrow(host, partId)
    const v = validateCustomPartDraft(draft, host.partLibrary())
    if (!v.ok) {
      throw new CommandError(
        `The part can't be saved yet:\n- ${v.errors.join('\n- ')}\nFix these and call create_custom_part again.`,
      )
    }
    const saved = await host.saveCustomPartLocal(draft)
    return {
      ...saved,
      message: `Saved "${saved.name}" to My parts${saved.replaced ? ' (replacing the earlier one)' : ''}. Use part id ${saved.partId}.`,
    }
  },
})

export const uploadCustomPart = defineHostCommand({
  name: 'upload_custom_part',
  description:
    'Ask to share a saved custom part from My parts through Cirku cloud as private, unlisted or public. It never uploads by itself: the app opens My parts and the user must click Upload there. Needs write access and a signed-in user.',
  group: 'build',
  readOnly: false,
  costly: false,
  input: z.object({
    partId,
    visibility: z.enum(['private', 'unlisted', 'public']),
  }),
  output: z.object({ status: z.literal('waiting_for_user'), message: z.string() }),
  async execute(host, { partId, visibility }) {
    const r = await host.requestCustomPartUpload(partId, visibility)
    if (r.status === 'not_signed_in') {
      throw new CommandError(
        'The user is not signed in, so nothing can be uploaded. Ask them to sign in (avatar menu) if they want to share the part.',
      )
    }
    if (r.status === 'no_such_part') {
      throw new CommandError(`"${partId}" is not in My parts. Call save_custom_part_local first.`)
    }
    return { status: 'waiting_for_user' as const, message: r.message }
  },
})
