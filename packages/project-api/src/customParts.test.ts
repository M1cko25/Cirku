import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import { readCirkuPart, writeCirkuPart } from '@cirku/parts/custom'
import { CommandError, createCommandRunner, createProjectApi, listCommandSchemas } from './index'
import { draftToPackage, specExample } from './customParts'
import { guideControlExamples } from './testing/controlExamples'
import { stubHost } from './testing/stubHost'

const NOW = '2026-12-17T00:00:00.000Z'

function setup(access?: 'read' | 'read-write') {
  const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'Parts', now: NOW }))
  const { host, customParts } = stubHost(() => api.project)
  return { api, host, customParts, runner: createCommandRunner({ api, host, access }) }
}

const gizduino = () => specExample().input

type Out = Record<string, unknown>
async function call(runner: ReturnType<typeof setup>['runner'], name: string, input: unknown) {
  return (await runner.invoke(name, input, { author: 'ai' })).output as Out
}

describe('get_part_spec_schema', () => {
  it('exports the spec JSON Schema, a guide and an example that is itself valid', async () => {
    const { runner } = setup('read')
    const out = (await call(runner, 'get_part_spec_schema', {})) as {
      schema: { properties: Record<string, unknown>; required?: string[] }
      guide: string[]
      example: Record<string, unknown>
      pinTypes: string[]
    }
    expect(out.schema.properties).toHaveProperty('body')
    expect(out.schema.properties).toHaveProperty('features')
    expect(out.guide.join(' ')).toMatch(/millimetres/)
    expect(out.pinTypes).toContain('digital')
    const made = await call(runner, 'create_custom_part', out.example)
    expect(made).toMatchObject({ valid: true, errors: [] })
  })

  it('the five part commands are in the public tool list with the right read-only flags', () => {
    const list = listCommandSchemas()
    const flag = (n: string) => list.find((c) => c.name === n)?.readOnly
    for (const n of [
      'get_part_spec_schema',
      'create_custom_part',
      'validate_custom_part',
      'preview_custom_part',
    ]) {
      expect(flag(n)).toBe(true)
    }
    expect(flag('save_custom_part_local')).toBe(false)
    expect(flag('upload_custom_part')).toBe(false)
  })
})

describe('create and validate', () => {
  it('makes a deterministic part id from the name and maps a board onto the Uno', async () => {
    const { runner } = setup()
    const a = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    const b = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    expect(a.partId).toBe(b.partId)
    expect(String(a.partId)).toMatch(/^custom_gizduino_[0-9a-f]{6}$/)
    expect(a.behaviour).toBe('behaves like "uno"')
    const pins = a.pins as { id: string; type: string; voltage?: number }[]
    expect(pins.find((p) => p.id === 'D13')).toMatchObject({ type: 'digital', voltage: 5 })
    expect(pins.find((p) => p.id === '3V3')).toMatchObject({ type: 'power', voltage: 3.3 })
    expect(pins.find((p) => p.id === 'GND_1')).toMatchObject({ type: 'gnd', voltage: 0 })
  })

  it('says in words what is wrong with a spec it cannot read', async () => {
    const { runner } = setup()
    const bad = {
      name: 'Bad',
      spec: {
        body: { widthMm: 1, depthMm: 400 },
        features: [{ kind: 'header', id: 'h', xMm: 0, yMm: 0 }],
      },
    }
    const err = await runner.invoke('create_custom_part', bad).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CommandError)
    const text = (err as Error).message
    expect(text).toMatch(/spec\.body\.widthMm/)
    expect(text).toMatch(/spec\.body\.depthMm/)
    expect(text).toMatch(/get_part_spec_schema/)
  })

  it('reports errors the AI can fix: unknown base part, unknown pin, duplicate ids, missing voltage', async () => {
    const { runner } = setup()
    await expect(
      runner.invoke('create_custom_part', { ...gizduino(), name: 'X', basedOn: 'nope' }),
    ).rejects.toThrow(/basedOn "nope" can't be copied. Choose one of: .*uno/)
    await expect(
      runner.invoke('create_custom_part', { ...gizduino(), name: 'X', pins: [{ id: 'Q9' }] }),
    ).rejects.toThrow(/"Q9" is not a pin of any header/)

    const dup = await call(runner, 'create_custom_part', {
      name: 'Dup',
      category: 'sensors',
      spec: {
        body: { widthMm: 30, depthMm: 20 },
        features: [
          { kind: 'header', id: 'a', xMm: -8, yMm: 0, cols: 2, pinIds: ['OUT', 'GND'] },
          { kind: 'header', id: 'b', xMm: 8, yMm: 0, cols: 2, pinIds: ['OUT', 'VCC'] },
        ],
      },
    })
    expect(dup.valid).toBe(false)
    const errors = (dup.errors as string[]).join('\n')
    expect(errors).toMatch(/Pin ids used more than once: OUT/)
    expect(errors).toMatch(/No voltage for pin OUT, VCC.*"voltage": 5/s)

    const fixed = await call(runner, 'create_custom_part', {
      name: 'Dup',
      category: 'sensors',
      pins: [
        { id: 'VCC', voltage: 5 },
        { id: 'OUT', voltage: 5 },
        { id: 'S', voltage: 5 },
      ],
      spec: {
        body: { widthMm: 30, depthMm: 20 },
        features: [
          { kind: 'header', id: 'a', xMm: -8, yMm: 0, cols: 2, pinIds: ['OUT', 'GND'] },
          { kind: 'header', id: 'b', xMm: 8, yMm: 0, cols: 2, pinIds: ['S', 'VCC'] },
        ],
      },
    })
    expect(fixed).toMatchObject({ valid: true })
  })

  it('warns about overlaps, pins off the board and a board nobody can run firmware on', async () => {
    const { runner } = setup()
    const out = await call(runner, 'create_custom_part', {
      name: 'Odd',
      category: 'boards',
      spec: {
        body: { widthMm: 20, depthMm: 20 },
        features: [
          { kind: 'header', id: 'a', xMm: 0, yMm: 0, cols: 4, pinIds: ['D0', 'D1', 'D2', 'GND'] },
          { kind: 'header', id: 'b', xMm: 2, yMm: 0, cols: 4, pinIds: ['D3', 'D4', 'D5', 'D6'] },
          { kind: 'header', id: 'c', xMm: 40, yMm: 0, cols: 1, pinIds: ['D7'] },
        ],
      },
    })
    const warnings = (out.warnings as string[]).join('\n')
    expect(warnings).toMatch(/overlap on the board: a\/b/)
    expect(warnings).toMatch(/Pin D7 sits outside the 20 × 20 mm board/)
    expect(warnings).toMatch(/cannot run firmware.*basedOn to the MCU/s)
  })

  it('validate_custom_part re-checks a stored draft and refuses an unknown one', async () => {
    const { runner } = setup()
    const made = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    const v = await call(runner, 'validate_custom_part', { partId: made.partId })
    expect(v).toMatchObject({ valid: true, name: 'gizDuino' })
    await expect(
      runner.invoke('validate_custom_part', { partId: 'custom_x_000000' }),
    ).rejects.toThrow(/Call create_custom_part first/)
  })
})

describe('preview', () => {
  it('renders a PNG headless, deterministically, with a dot position per pin', async () => {
    const { runner } = setup()
    const made = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    const a = (await call(runner, 'preview_custom_part', {
      partId: made.partId,
      width: 240,
      height: 160,
    })) as {
      mimeType: string
      base64: string
      pins: { id: string; x: number; y: number }[]
    }
    expect(a.mimeType).toBe('image/png')
    const bytes = Buffer.from(a.base64, 'base64')
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(bytes.readUInt32BE(16)).toBe(240)
    expect(bytes.readUInt32BE(20)).toBe(160)
    expect(a.pins).toHaveLength((made.pins as unknown[]).length)
    expect(a.pins.every((p) => p.x > 0 && p.x < 240 && p.y > 0 && p.y < 160)).toBe(true)
    const b = await call(runner, 'preview_custom_part', {
      partId: made.partId,
      width: 240,
      height: 160,
    })
    expect(b.base64).toBe(a.base64)
    const turned = await call(runner, 'preview_custom_part', {
      partId: made.partId,
      width: 240,
      height: 160,
      yawDeg: 120,
    })
    expect(turned.base64).not.toBe(a.base64)
  })

  it('the preview comes out of MCP as an image block', async () => {
    const { runner } = setup()
    const made = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    const out = await call(runner, 'preview_custom_part', { partId: made.partId })
    expect(typeof out.base64).toBe('string')
    expect(out.mimeType).toBe('image/png')
  })
})

describe('save and upload', () => {
  it('create → validate → save round trip: lands in My parts as an AI-made package that reads back', async () => {
    const { runner, customParts, host } = setup()
    const made = await call(runner, 'create_custom_part', {
      ...gizduino(),
      name: 'gizDuino',
      datasheet: 'gizduino.pdf',
    })
    await call(runner, 'validate_custom_part', { partId: made.partId })
    expect(customParts.saved.size).toBe(0)
    const saved = await call(runner, 'save_custom_part_local', { partId: made.partId })
    expect(saved).toMatchObject({ partId: made.partId, name: 'gizDuino', replaced: false })
    const pkg = customParts.saved.get(String(made.partId))!
    expect(pkg.meta).toMatchObject({ origin: 'ai', verified: false, modelSource: 'spec' })
    expect(pkg.meta.behaviour).toEqual({ kind: 'based_on', partId: 'uno' })
    expect(pkg.manifest.behaviour).toBe('based_on:uno')
    const back = readCirkuPart(writeCirkuPart(pkg))
    expect(back.ok).toBe(true)
    if (back.ok) expect(back.pkg.manifest.pins.map((p) => p.id)).toContain('D13')
    expect(host.partLibrary().has(String(made.partId))).toBe(true)
    // Saving again replaces it.
    expect(await call(runner, 'save_custom_part_local', { partId: made.partId })).toMatchObject({
      replaced: true,
    })
    // The saved part can be placed.
    const placed = await runner.invoke(
      'add_device',
      { partId: made.partId, id: 'giz', sketch: '// x' },
      { author: 'ai' },
    )
    expect(placed.changes).toBeDefined()
  })

  it('refuses to save a draft with errors, and says what to fix', async () => {
    const { runner, customParts } = setup()
    const made = await call(runner, 'create_custom_part', {
      name: 'Bare',
      spec: {
        body: { widthMm: 20, depthMm: 20 },
        features: [{ kind: 'header', id: 'a', xMm: 0, yMm: 0, cols: 2, pinIds: ['X', 'Y'] }],
      },
    })
    expect(made.valid).toBe(false)
    await expect(runner.invoke('save_custom_part_local', { partId: made.partId })).rejects.toThrow(
      /can't be saved yet:\n- No voltage for pin X, Y/,
    )
    expect(customParts.saved.size).toBe(0)
  })

  it('read-only access can design and look but not save or upload', async () => {
    const { runner, customParts } = setup('read')
    const made = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    await call(runner, 'validate_custom_part', { partId: made.partId })
    await call(runner, 'preview_custom_part', { partId: made.partId })
    await expect(runner.invoke('save_custom_part_local', { partId: made.partId })).rejects.toThrow(
      /read-only/,
    )
    await expect(
      runner.invoke('upload_custom_part', { partId: made.partId, visibility: 'unlisted' }),
    ).rejects.toThrow(/read-only/)
    expect(customParts.saved.size).toBe(0)
  })

  it('upload needs a signed-in user and a saved part, and only asks: the user clicks in the app', async () => {
    const { runner, customParts } = setup()
    const made = await call(runner, 'create_custom_part', { ...gizduino(), name: 'gizDuino' })
    const ask = { partId: made.partId, visibility: 'unlisted' }
    await expect(runner.invoke('upload_custom_part', ask)).rejects.toThrow(/not signed in/)
    customParts.state.signedIn = true
    await expect(runner.invoke('upload_custom_part', ask)).rejects.toThrow(
      /save_custom_part_local first/,
    )
    await call(runner, 'save_custom_part_local', { partId: made.partId })
    const out = await call(runner, 'upload_custom_part', ask)
    expect(out.status).toBe('waiting_for_user')
    // The command only recorded a request; there is no upload path in the host contract.
    expect(customParts.uploadRequests).toEqual([{ partId: made.partId, visibility: 'unlisted' }])
    await expect(
      runner.invoke('upload_custom_part', { partId: made.partId, visibility: 'everyone' }),
    ).rejects.toThrow(/Invalid input/)
  })
})

describe('create_custom_part with a behaviour script (7.9)', () => {
  const SCRIPT = `module.exports = { create() { return { step() { return { pinDrives: { D13: { mode: 'output_high' } } } } } } }`

  it('test-runs the script, keeps the part unverified and saves the script only after it passed', async () => {
    const { host, runner, customParts } = setup()
    const seen: { script: string; pins: readonly string[] }[] = []
    host.testBehaviourScript = async (script, pins) => {
      seen.push({ script, pins })
      return { ok: true, reads: [], drives: [{ pin: 'D13', value: 'output_high' }] }
    }
    const input = { ...(gizduino() as Record<string, unknown>), basedOn: undefined }
    const first = (await call(runner, 'create_custom_part', { ...input, script: SCRIPT })) as {
      pins: { id: string; voltage?: number }[]
    }
    // a script part has no twin to copy voltages from: give every pin without one a level
    const pins = first.pins
      .filter((p) => p.voltage === undefined)
      .map((p) => ({ id: p.id, voltage: 5 }))
    const made = (await call(runner, 'create_custom_part', { ...input, pins, script: SCRIPT })) as {
      partId: string
      valid: boolean
      errors: string[]
      script: { test: string; lines: number; drives: { pin: string }[] }
    }
    expect(seen.length).toBeGreaterThan(0)
    expect(seen[0]!.pins).toContain('D13')
    expect(made.script).toMatchObject({ test: 'passed', lines: 1 })
    expect(made.script.drives).toEqual([{ pin: 'D13', value: 'output_high' }])
    expect(made.errors.join(' ')).not.toMatch(/script/i)
    await call(runner, 'save_custom_part_local', { partId: made.partId })
    const pkg = customParts.saved.get(made.partId)!
    expect(pkg.behaviourScript).toBe(SCRIPT)
    expect(pkg.meta).toMatchObject({ origin: 'ai', verified: false, behaviour: { kind: 'script' } })
  })

  it('blocks saving when the script fails its test and says why', async () => {
    const { runner, host } = setup()
    host.testBehaviourScript = async () => ({ ok: false, message: 'oops (line 3)' })
    const input = { ...(gizduino() as Record<string, unknown>), basedOn: undefined }
    const made = (await call(runner, 'create_custom_part', { ...input, script: SCRIPT })) as {
      partId: string
      valid: boolean
      errors: string[]
      script: { test: string; message: string }
    }
    expect(made.valid).toBe(false)
    expect(made.script).toMatchObject({ test: 'failed', message: 'oops (line 3)' })
    expect(made.errors.join(' ')).toContain('oops (line 3)')
    await expect(call(runner, 'save_custom_part_local', { partId: made.partId })).rejects.toThrow(
      /can't be saved/,
    )
  })

  it('refuses a script together with basedOn', async () => {
    const { runner } = setup()
    await expect(
      call(runner, 'create_custom_part', { ...(gizduino() as object), script: SCRIPT }),
    ).rejects.toThrow(/only one of basedOn, template or script/)
  })
})

describe('controls (Custom Controls v1)', () => {
  const joystick = () => guideControlExamples()[1]!

  it('puts clickable controls on their board item and keeps them in the .cirkupart file', async () => {
    const { runner, customParts } = setup('read-write')
    const made = await call(runner, 'create_custom_part', joystick())
    expect(made.controls).toEqual([
      { id: 'x', kind: 'slider', label: 'X' },
      { id: 'y', kind: 'slider', label: 'Y' },
      { id: 'sw', kind: 'button', label: 'Press stick' },
    ])
    const draft = customParts.host.getCustomPartDraft(String(made.partId))!
    const pkg = draftToPackage(draft, { modelGlb: null, thumbnailPng: null, now: NOW })
    const sw = pkg.manifest.controls!.find((c) => c.id === 'sw')!
    expect(sw).toMatchObject({ spot: { featureId: 'cap', sizeMm: [15, 15] } })
    const back = readCirkuPart(writeCirkuPart({ ...pkg, modelGlb: new Uint8Array([1]) }))
    expect(back).toMatchObject({ ok: true })
    if (back.ok) expect(back.pkg.manifest.controls).toEqual(pkg.manifest.controls)
  })

  it('says how to fix a spot or a pin that does not exist', async () => {
    const { runner } = setup()
    const button = (extra: object) => ({
      ...joystick(),
      controls: [{ kind: 'button', id: 'b', label: 'B', ...extra }],
    })
    await expect(runner.invoke('create_custom_part', button({ spot: 'nope' }))).rejects.toThrow(
      /"nope", which is not a feature id.*Use one of: base, stick, cap, j1/,
    )
    const pin = await call(
      runner,
      'create_custom_part',
      button({ action: { kind: 'connect_pins', pins: ['SW', 'Q9'] } }),
    )
    expect((pin.errors as string[]).join()).toMatch(/connects pin "Q9", which doesn't exist/)
    const noScript = await call(runner, 'create_custom_part', button({}))
    expect((noScript.errors as string[]).join()).toMatch(/the part has no script/)
  })

  it('passes a control value on to the simulation', async () => {
    const { runner, host } = setup('read-write')
    const seen: unknown[] = []
    host.triggerEvent = async (e) => void seen.push(e)
    await call(runner, 'start', {})
    const event = { kind: 'set_control', partId: 'p', control: 'sw', value: true, holdMs: 100 }
    await call(runner, 'trigger_event', event)
    expect(seen).toEqual([event])
  })
})
