import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import {
  createCommandRunner,
  createProjectApi,
  type CircuitProblem,
  type ProjectHost,
} from '@cirku/project-api'
import type {
  AiProvider,
  ApiBlock,
  ModelRequest,
  ProposedStep,
  StreamEvent,
} from '@/types/assistant'
import { applySteps, formatCheckFeedback } from './applyService'
import { runAssistantTurn } from './assistantService'
import { buildTools } from './assistantTools'
import { buildContext, type ContextSnapshot } from './contextBuilder'

const NOW = '2026-12-17T00:00:00.000Z'

/** Events of one assistant reply: text chunks and tool calls, like the Messages API streams them. */
function reply(
  blocks: ({ text: string } | { tool: string; id: string; input: unknown })[],
  stop: string,
): StreamEvent[] {
  const events: StreamEvent[] = [{ type: 'message_start', message: {} }]
  blocks.forEach((b, index) => {
    if ('text' in b) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
      const mid = Math.ceil(b.text.length / 2)
      for (const part of [b.text.slice(0, mid), b.text.slice(mid)])
        events.push({
          type: 'content_block_delta',
          index,
          delta: { type: 'text_delta', text: part },
        })
    } else {
      events.push({
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id: b.id, name: b.tool, input: {} },
      })
      const json = JSON.stringify(b.input)
      const mid = Math.ceil(json.length / 2)
      for (const part of [json.slice(0, mid), json.slice(mid)])
        events.push({
          type: 'content_block_delta',
          index,
          delta: { type: 'input_json_delta', partial_json: part },
        })
    }
    events.push({ type: 'content_block_stop', index })
  })
  events.push({ type: 'message_delta', delta: { stop_reason: stop } })
  events.push({ type: 'message_stop' })
  return events
}

/** A scripted model: no network, no key. Records every request it receives. */
function scriptedProvider(script: StreamEvent[][]) {
  const requests: ModelRequest[] = []
  const provider: AiProvider = {
    async stream(request, onEvent) {
      requests.push(JSON.parse(JSON.stringify(request)))
      const next = script.shift()
      if (!next) throw new Error('script ended')
      for (const event of next) onEvent(event)
    },
  }
  return { provider, requests }
}

function setup(
  access: 'read' | 'read-write' = 'read-write',
  problems: () => CircuitProblem[] = () => [],
) {
  const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'Test', now: NOW }))
  const host = { checkCircuit: problems } as unknown as ProjectHost
  const runner = createCommandRunner({ api, host, access })
  return { api, host, runner }
}

describe('assistant turn', () => {
  it('streams text deltas to the UI', async () => {
    const { runner, api } = setup()
    const { provider } = scriptedProvider([
      reply([{ text: 'The LED needs a resistor.' }], 'end_turn'),
    ])
    const chunks: string[] = []
    const result = await runAssistantTurn({
      provider,
      runner,
      model: 'm',
      mode: 'explain',
      history: [{ role: 'user', content: 'why?' }],
      project: () => api.project,
      onText: (d) => chunks.push(d),
    })
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).toBe('The LED needs a resistor.')
    expect(result.text).toBe('The LED needs a resistor.')
    expect(result.steps).toEqual([])
  })

  it('runs read-only tools directly and returns their result to the model', async () => {
    const { runner, api } = setup()
    const { provider, requests } = scriptedProvider([
      reply([{ tool: 'get_project', id: 't1', input: {} }], 'tool_use'),
      reply([{ text: 'Empty project.' }], 'end_turn'),
    ])
    const result = await runAssistantTurn({
      provider,
      runner,
      model: 'm',
      mode: 'explain',
      history: [{ role: 'user', content: 'what is here?' }],
      project: () => api.project,
    })
    expect(requests).toHaveLength(2)
    const last = requests[1]!.messages.at(-1)!.content as ApiBlock[]
    expect(last[0]!).toMatchObject({ type: 'tool_result', tool_use_id: 't1' })
    expect(last[0]!.is_error).toBeUndefined()
    expect(result.text).toBe('Empty project.')
  })

  it('Explain mode offers only read tools and refuses a change the model tries anyway', async () => {
    const { runner, api } = setup('read')
    expect(buildTools('explain').map((t) => t.name)).not.toContain('add_part')
    expect(buildTools('suggest').map((t) => t.name)).toContain('add_part')
    const { provider, requests } = scriptedProvider([
      reply(
        [{ tool: 'add_part', id: 't1', input: { id: 'led1', partId: 'led_5mm', name: 'LED' } }],
        'tool_use',
      ),
      reply([{ text: 'I cannot change it.' }], 'end_turn'),
    ])
    const result = await runAssistantTurn({
      provider,
      runner,
      model: 'm',
      mode: 'explain',
      history: [{ role: 'user', content: 'add an LED' }],
      project: () => api.project,
    })
    const blocks = requests[1]!.messages.at(-1)!.content as ApiBlock[]
    expect(blocks[0]!).toMatchObject({ type: 'tool_result', is_error: true })
    expect(result.steps).toEqual([])
    expect(api.project.parts).toHaveLength(0)
    // A read-only runner refuses the command on its own as well.
    await expect(runner.invoke('add_part', { id: 'a', partId: 'x', name: 'x' })).rejects.toThrow(
      'read-only',
    )
  })

  it('Suggest mode collects changing commands into steps without applying them', async () => {
    const { runner, api } = setup()
    const { provider, requests } = scriptedProvider([
      reply(
        [
          { tool: 'add_part', id: 't1', input: { id: 'led1', partId: 'led_5mm', name: 'Red LED' } },
          { tool: 'rename_project', id: 't2', input: { name: 'Blinker' } },
          { tool: 'rename_project', id: 't3', input: { name: '' } },
        ],
        'tool_use',
      ),
      reply([{ text: 'Added an LED.' }], 'end_turn'),
    ])
    const result = await runAssistantTurn({
      provider,
      runner,
      model: 'm',
      mode: 'suggest',
      history: [{ role: 'user', content: 'add an LED' }],
      project: () => api.project,
    })
    expect(result.steps.map((s) => s.label)).toEqual([
      'Add led_5mm as led1',
      'Rename project to "Blinker"',
    ])
    expect(result.steps.every((s) => s.selected)).toBe(true)
    expect(api.project.parts).toHaveLength(0)
    expect(api.canUndo).toBe(false)
    const back = requests[1]!.messages.at(-1)!.content as ApiBlock[]
    expect(String(back[0]!.content)).toContain('NOT applied')
    expect(back[2]).toMatchObject({ is_error: true }) // invalid input is reported to the model
  })

  it('keeps thinking blocks and signatures when replaying the assistant turn', async () => {
    const { runner, api } = setup()
    const first: StreamEvent[] = [
      {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '', signature: '' },
      },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'signature_delta', signature: 'sig' },
      },
      { type: 'content_block_stop', index: 0 },
      ...reply([{ tool: 'get_project', id: 't1', input: {} }], 'tool_use')
        .slice(1, -2)
        .map((e) => ('index' in e ? { ...e, index: 1 } : e)),
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
    ]
    const { provider, requests } = scriptedProvider([first, reply([{ text: 'ok' }], 'end_turn')])
    await runAssistantTurn({
      provider,
      runner,
      model: 'm',
      mode: 'explain',
      history: [{ role: 'user', content: 'x' }],
      project: () => api.project,
    })
    const replayed = requests[1]!.messages.at(-2)!.content as ApiBlock[]
    expect(replayed[0]!).toEqual({ type: 'thinking', thinking: 'hm', signature: 'sig' })
  })
})

describe('apply', () => {
  const steps = [
    { id: 's1', name: 'add_part', input: { id: 'led1', partId: 'led_5mm', name: 'LED' } },
    { id: 's2', name: 'add_part', input: { id: 'led2', partId: 'led_5mm', name: 'LED 2' } },
  ].map((s) => ({ ...s, label: s.name, kind: 'part' as const, selected: true })) as ProposedStep[]

  it('applies the steps as one batch: one undo step by author ai', async () => {
    const { runner, api, host } = setup()
    await applySteps(runner, steps, () => host.checkCircuit())
    expect(api.project.parts.map((p) => p.id)).toEqual(['led1', 'led2'])
    expect(api.history).toEqual([{ name: 'batch', author: 'ai' }])
    expect(api.undo()).toBe(true)
    expect(api.project.parts).toHaveLength(0)
    expect(api.canUndo).toBe(false)
  })

  it('applies only the selected steps', async () => {
    const { runner, api, host } = setup()
    await applySteps(runner, [steps[1]!], () => host.checkCircuit())
    expect(api.project.parts.map((p) => p.id)).toEqual(['led2'])
  })

  it('changes nothing when a step fails', async () => {
    const { runner, api, host } = setup()
    const bad = { ...steps[1]!, name: 'remove_part', input: { id: 'nope' } }
    await expect(
      applySteps(runner, [steps[0]!, bad as ProposedStep], () => host.checkCircuit()),
    ).rejects.toThrow()
    expect(api.project.parts).toHaveLength(0)
    expect(api.canUndo).toBe(false)
  })

  it('reports only new rule-check warnings and formats them for the model', async () => {
    const old: CircuitProblem = { severity: 'warning', message: 'Old problem', partIds: [] }
    const fresh: CircuitProblem = {
      severity: 'warning',
      message: '5 V into a 3.3 V pin on esp1 D4',
      partIds: ['esp1'],
    }
    let applied = false
    const { runner, host } = setup('read-write', () => (applied ? [old, fresh] : [old]))
    const before = () => host.checkCircuit()
    const wrapped = {
      invoke: async (...args: Parameters<typeof runner.invoke>) => {
        const r = await runner.invoke(...args)
        applied = true
        return { ...r, warnings: host.checkCircuit() }
      },
    }
    const result = await applySteps(wrapped, steps, before)
    expect(result.warnings).toEqual([fresh])
    expect(formatCheckFeedback(result.warnings)).toContain('5 V into a 3.3 V pin on esp1 D4')
  })

  it('the runner itself returns warnings for an AI change', async () => {
    const fresh: CircuitProblem = { severity: 'warning', message: 'Shorted', partIds: [] }
    const { runner, host } = setup('read-write', () => [fresh])
    const result = await applySteps(runner, steps, () => [])
    expect(result.warnings).toEqual([fresh])
    expect(host.checkCircuit()).toHaveLength(1)
  })
})

describe('context', () => {
  const snapshot: ContextSnapshot = {
    selection: [{ id: 'led1', name: 'LED', partId: 'led_5mm', properties: { color: 'red' } }],
    wiring: [{ id: 'w1', from: 'uno.D13', to: 'led1.anode' }],
    parts: [{ id: 'led1', partId: 'led_5mm', name: 'LED' }],
    serial: Array.from({ length: 300 }, (_, i) => `line ${i}`),
    terminal: [],
    problems: [
      { severity: 'error', message: 'expected ;', file: 'a.ino', line: 3, source: 'compiler' },
    ],
    code: [{ path: 'a.ino', content: 'void setup(){}' }],
  }

  it('includes only the chips that are on', () => {
    const text = buildContext(snapshot, ['selection', 'serial'])
    expect(text).toContain('led1 (led_5mm)')
    expect(text).toContain('line 299')
    expect(text).not.toContain('line 99\n')
    expect(text).not.toContain('uno.D13')
    expect(text).not.toContain('expected ;')
  })

  it('adds compile errors and code on request', () => {
    const text = buildContext(snapshot, ['compile', 'code', 'wiring'])
    expect(text).toContain('a.ino:3: expected ;')
    expect(text).toContain('void setup(){}')
    expect(text).toContain('uno.D13 -> led1.anode')
  })
})
