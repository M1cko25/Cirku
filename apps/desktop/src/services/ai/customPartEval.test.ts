import { afterEach, describe, expect, it } from 'vitest'
import { BLINK_ATMEGA328P_HEX } from '@cirku/emulators'
import { createEmptyProject } from '@cirku/project-format'
import {
  createCommandRunner,
  createMemoryCustomPartsHost,
  createProjectApi,
  type ProjectHost,
} from '@cirku/project-api'
import { getArduinoBoardSpec, setCustomBoardAliases } from '@/services/compilerService'
import { SimSessionCore } from '@/sim/simSessionCore'
import { pirDht22Config } from '@/sim/fixtures/pirDht22'
import type {
  AiProvider,
  ApiBlock,
  ModelRequest,
  ProposedStep,
  StreamEvent,
} from '@/types/assistant'
import { applySteps } from './applyService'
import { runAssistantTurn } from './assistantService'

/**
 * The plan's eval for 6.8, headless: a scripted fake model makes a gizDuino from a short spec,
 * the user applies the card, and Blink runs on it (pin 13 toggles). No network, no key, no app.
 */

const NOW = '2026-12-17T00:00:00.000Z'
const BLINK_SKETCH =
  'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }\n'

/** A short spec for a gizDuino: an ATmega328P/644 Uno-compatible board. */
const GIZDUINO_SPEC = {
  body: { widthMm: 68, depthMm: 53, color: '#c0392b' },
  features: [
    {
      kind: 'header',
      id: 'digital',
      xMm: 0,
      yMm: -24,
      cols: 14,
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
      cols: 8,
      pinIds: ['5V', '3V3', 'GND_1', 'GND_2', 'VIN', 'A0', 'A1', 'A2'],
    },
    { kind: 'chip', id: 'mcu', xMm: 0, yMm: 0, package: 'dip', widthMm: 10, depthMm: 35 },
    { kind: 'usb', id: 'usb', xMm: -34, yMm: 0, type: 'b' },
    { kind: 'led', id: 'l13', xMm: 20, yMm: -15 },
  ],
}

function toolTurn(calls: { tool: string; id: string; input: unknown }[]): StreamEvent[] {
  const events: StreamEvent[] = [{ type: 'message_start', message: {} }]
  calls.forEach((c, index) => {
    events.push({
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id: c.id, name: c.tool, input: {} },
    })
    events.push({
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.input) },
    })
    events.push({ type: 'content_block_stop', index })
  })
  events.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' } })
  return events
}

function textTurn(text: string): StreamEvent[] {
  return [
    { type: 'message_start', message: {} },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  ]
}

/** Each script entry sees the request, like a real model reading the tool results it got. */
function scriptedModel(script: ((request: ModelRequest) => StreamEvent[])[]) {
  const requests: ModelRequest[] = []
  const provider: AiProvider = {
    async stream(request, onEvent) {
      requests.push(JSON.parse(JSON.stringify(request)))
      const next = script.shift()
      if (!next) throw new Error('script ended')
      for (const e of next(request)) onEvent(e)
    },
  }
  return { provider, requests }
}

function lastToolResults(request: ModelRequest): ApiBlock[] {
  return request.messages.at(-1)!.content as ApiBlock[]
}

function resultJson(block: ApiBlock): Record<string, unknown> {
  const content = block.content
  const text =
    typeof content === 'string'
      ? content
      : (content as ApiBlock[]).find((b) => b.type === 'text')!.text
  return JSON.parse(String(text)) as Record<string, unknown>
}

afterEach(() => setCustomBoardAliases(new Map()))

describe('6.8 eval: make a gizDuino from a short spec and run Blink on it', () => {
  it('scripted model → card with preview → apply saves to My parts and adds the board → pin 13 toggles', async () => {
    const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'giz', now: NOW }))
    const memory = createMemoryCustomPartsHost({ now: () => NOW })
    const host = { checkCircuit: () => [], ...memory.host } as unknown as ProjectHost
    const runner = createCommandRunner({ api, host })

    let partId = ''
    const { provider, requests } = scriptedModel([
      // 1. Read the schema and make the draft.
      () =>
        toolTurn([
          { tool: 'get_part_spec_schema', id: 't1', input: {} },
          {
            tool: 'create_custom_part',
            id: 't2',
            input: {
              name: 'gizDuino',
              category: 'boards',
              basedOn: 'uno',
              datasheet: 'gizduino-datasheet.pdf',
              spec: GIZDUINO_SPEC,
            },
          },
        ]),
      // 2. See the result, check it and look at it.
      (request) => {
        const created = resultJson(lastToolResults(request)[1]!)
        partId = String(created.partId)
        expect(created.valid).toBe(true)
        return toolTurn([
          { tool: 'validate_custom_part', id: 't3', input: { partId } },
          { tool: 'preview_custom_part', id: 't4', input: { partId } },
        ])
      },
      // 3. Propose: save the part and put a gizDuino with the Blink sketch into the project.
      () =>
        toolTurn([
          { tool: 'save_custom_part_local', id: 't5', input: { partId } },
          { tool: 'add_device', id: 't6', input: { partId, id: 'giz', sketch: BLINK_SKETCH } },
        ]),
      () => textTurn('The gizDuino is on the card: a 68 × 53 mm board that runs as an Uno.'),
    ])

    const turn = await runAssistantTurn({
      provider,
      runner,
      model: 'fake',
      mode: 'suggest',
      history: [{ role: 'user', content: 'Make a gizDuino from this datasheet and blink pin 13.' }],
      project: () => api.project,
      draftName: (id) => memory.drafts.get(id)?.name,
    })

    // The model got the preview as a picture, and real pin lists.
    const previewResult = lastToolResults(requests[2]!)[1]!
    expect(previewResult.tool_use_id).toBe('t4')
    expect((previewResult.content as ApiBlock[])[0]).toMatchObject({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png' },
    })
    expect(memory.saved.size).toBe(0) // nothing saved by proposing

    // The card: Create part, Save to My parts, Add board. Nothing is applied yet.
    expect(turn.steps.map((s: ProposedStep) => s.label)).toEqual([
      'Create part gizDuino',
      'Save "gizDuino" to My parts',
      `Add board ${partId} with firmware`,
    ])
    expect(turn.steps[0]).toMatchObject({ locked: true, partId })
    expect(turn.steps[1]).toMatchObject({ partId })
    expect(api.project.parts).toHaveLength(0)

    // Apply: the part is saved first, then the board is added as one undo step by the AI.
    const applied = await applySteps(runner, turn.steps, () => [])
    expect(applied).toMatchObject({ projectChanged: true, savedPartIds: [partId] })
    expect(memory.saved.has(partId)).toBe(true)
    expect(api.project.parts.map((p) => p.partId)).toEqual([partId])
    expect(api.history).toHaveLength(1)
    expect(api.history[0]!.author).toBe('ai')
    api.undo()
    expect(api.project.parts).toHaveLength(0)
    api.redo()

    // The saved part runs as an Uno through the existing board mechanism (no new emulator).
    const pkg = memory.saved.get(partId)!
    setCustomBoardAliases(new Map([[partId, 'uno']]))
    const spec = getArduinoBoardSpec(partId)!
    expect(spec.mcu).toBe('atmega328p')
    expect(spec.fqbn).toBe('arduino:avr:uno')

    const base = pirDht22Config(BLINK_ATMEGA328P_HEX)
    const part = api.project.parts[0]!
    const core = new SimSessionCore({
      ...base,
      parts: [part],
      wires: [],
      contacts: [],
      manifests: [pkg.manifest],
      boards: [{ id: part.id, partId, mcu: spec.mcu, hex: BLINK_ATMEGA328P_HEX }],
      customBehaviours: [{ manifest: pkg.manifest, meta: pkg.meta }],
    })
    const levels: number[] = []
    let l13 = 0
    for (let ms = 0; ms < 2200; ms += 50) {
      core.stepSlices(50)
      const led = core.takeSnapshot().boardLeds?.[part.id]
      if (led) l13 = led.l13
      levels.push(l13)
    }
    core.dispose()
    const on = levels.filter((v) => v > 0.5).length
    const off = levels.filter((v) => v <= 0.5).length
    expect(on).toBeGreaterThan(5)
    expect(off).toBeGreaterThan(5)
    // About 1 Hz: two full periods in 2.2 s means at least 3 edges.
    const edges = levels.filter((v, i) => i > 0 && v > 0.5 !== levels[i - 1]! > 0.5).length
    expect(edges).toBeGreaterThanOrEqual(3)
  }, 60_000)

  it('Explain mode cannot make parts and nothing is queued; upload is never offered to the model', async () => {
    const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'x', now: NOW }))
    const memory = createMemoryCustomPartsHost({ now: () => NOW })
    const host = { checkCircuit: () => [], ...memory.host } as unknown as ProjectHost
    const runner = createCommandRunner({ api, host, access: 'read' })
    const { provider, requests } = scriptedModel([
      () =>
        toolTurn([
          { tool: 'create_custom_part', id: 'x1', input: { name: 'A', spec: GIZDUINO_SPEC } },
        ]),
      () => textTurn('Switch to Suggest mode.'),
    ])
    const turn = await runAssistantTurn({
      provider,
      runner,
      model: 'fake',
      mode: 'explain',
      history: [{ role: 'user', content: 'make a part' }],
      project: () => api.project,
    })
    expect(turn.steps).toEqual([])
    expect(memory.drafts.size).toBe(0)
    const names = requests[0]!.tools.map((t) => t.name)
    expect(names).not.toContain('create_custom_part')
    expect(names).not.toContain('upload_custom_part')
    expect(lastToolResults(requests[1]!)[0]).toMatchObject({ is_error: true })

    const suggest = scriptedModel([() => textTurn('hi')])
    await runAssistantTurn({
      provider: suggest.provider,
      runner,
      model: 'fake',
      mode: 'suggest',
      history: [{ role: 'user', content: 'hi' }],
      project: () => api.project,
    })
    const tools = suggest.requests[0]!.tools.map((t) => t.name)
    expect(tools).toEqual(
      expect.arrayContaining([
        'get_part_spec_schema',
        'create_custom_part',
        'preview_custom_part',
        'save_custom_part_local',
      ]),
    )
    expect(tools).not.toContain('upload_custom_part')
  })

  it('a failed apply saves nothing: the part is removed again when the board step fails', async () => {
    const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'x', now: NOW }))
    const memory = createMemoryCustomPartsHost({ now: () => NOW })
    const host = { checkCircuit: () => [], ...memory.host } as unknown as ProjectHost
    const runner = createCommandRunner({ api, host })
    const made = await runner.invoke('create_custom_part', {
      name: 'gizDuino',
      category: 'boards',
      basedOn: 'uno',
      spec: GIZDUINO_SPEC,
    })
    const partId = (made.output as { partId: string }).partId
    const removed: string[] = []
    const steps: ProposedStep[] = [
      {
        id: 's1',
        name: 'save_custom_part_local',
        input: { partId },
        label: 'save',
        kind: 'part',
        selected: true,
      },
      {
        id: 's2',
        name: 'add_part',
        input: { id: 'x' },
        label: 'bad',
        kind: 'part',
        selected: true,
      },
    ]
    await expect(
      applySteps(runner, steps, () => [], {
        removeSavedPart: async (id) => {
          removed.push(id)
          memory.saved.delete(id)
        },
      }),
    ).rejects.toThrow()
    expect(removed).toEqual([partId])
    expect(memory.saved.size).toBe(0)
  })
})
