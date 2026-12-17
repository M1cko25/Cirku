import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import { useAssistantStore } from './assistant'
import { useAiSettingsStore } from './aiSettings'
import { useProjectStore } from './project'
import type { AiProvider, ModelRequest, StreamEvent } from '@/types/assistant'

function reply(
  blocks: ({ text: string } | { tool: string; id: string; input: unknown })[],
  stop: string,
): StreamEvent[] {
  const events: StreamEvent[] = []
  blocks.forEach((b, index) => {
    if ('text' in b) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
      events.push({
        type: 'content_block_delta',
        index,
        delta: { type: 'text_delta', text: b.text },
      })
    } else {
      events.push({
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id: b.id, name: b.tool, input: {} },
      })
      events.push({
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) },
      })
    }
    events.push({ type: 'content_block_stop', index })
  })
  events.push({ type: 'message_delta', delta: { stop_reason: stop } })
  return events
}

function script(turns: StreamEvent[][]) {
  const requests: ModelRequest[] = []
  const provider: AiProvider = {
    async stream(request, onEvent) {
      requests.push(JSON.parse(JSON.stringify(request)))
      for (const e of turns.shift() ?? []) onEvent(e)
    },
  }
  return { provider, requests }
}

describe('assistant store', () => {
  beforeEach(() => setActivePinia(createPinia()))
  const platform = createMockPlatform()

  it('Suggest: proposes a card, applies it as one AI undo step, and feeds ERC warnings back', async () => {
    const assistant = useAssistantStore()
    const project = useProjectStore()
    useAiSettingsStore().hasKey = true
    const { provider, requests } = script([
      reply(
        [
          { text: 'Here is an LED. ' },
          { tool: 'add_part', id: 'a', input: { id: 'uno1', partId: 'uno', name: 'Uno' } },
          { tool: 'add_part', id: 'b', input: { id: 'led1', partId: 'led_5mm', name: 'LED' } },
          {
            tool: 'add_wire',
            id: 'c',
            input: {
              id: 'w1',
              from: { partInstanceId: 'uno1', pinId: 'D13' },
              to: { partInstanceId: 'led1', pinId: 'anode' },
            },
          },
          {
            tool: 'add_wire',
            id: 'd',
            input: {
              id: 'w2',
              from: { partInstanceId: 'led1', pinId: 'cathode' },
              to: { partInstanceId: 'uno1', pinId: 'GND_3' },
            },
          },
        ],
        'tool_use',
      ),
      reply([{ text: 'Card ready.' }], 'end_turn'),
      reply([{ text: 'Add a resistor in series.' }], 'end_turn'),
    ])
    assistant.setProvider(provider)
    assistant.setMode('suggest')
    await assistant.send(platform, 'add an LED on D13')

    const card = assistant.entries.find((e) => e.proposal)!
    expect(card.text).toContain('Here is an LED.')
    expect(card.proposal!.steps).toHaveLength(4)
    expect(project.project.parts).toHaveLength(0) // nothing applied yet

    await assistant.apply(platform, card.id, true)
    expect(project.project.parts.map((p) => p.id)).toEqual(['uno1', 'led1'])
    const applied = assistant.entries.find((e) => e.proposal)!.proposal!
    expect(applied.status).toBe('applied')
    expect(applied.warnings.length).toBeGreaterThan(0) // LED without resistor

    // The warning went back to the model, which answered in a follow-up turn.
    const last = requests.at(-1)!.messages.at(-1)!
    expect(String(last.content)).toContain('electrical check')
    expect(assistant.entries.at(-1)!.text).toBe('Add a resistor in series.')

    // One undo removes the whole AI change.
    project.undo()
    expect(project.project.parts).toHaveLength(0)
    expect(project.canUndo).toBe(false)
  })

  it('Explain: never changes the project, even if the model asks to', async () => {
    const assistant = useAssistantStore()
    const project = useProjectStore()
    const { provider } = script([
      reply(
        [{ tool: 'add_part', id: 'a', input: { id: 'x', partId: 'uno', name: 'U' } }],
        'tool_use',
      ),
      reply([{ text: 'Switch to Suggest mode to change things.' }], 'end_turn'),
    ])
    assistant.setProvider(provider)
    await assistant.send(platform, 'add an Uno')
    expect(project.project.parts).toHaveLength(0)
    expect(assistant.entries.some((e) => e.proposal)).toBe(false)
  })

  it('shows a readable error when the provider fails', async () => {
    const assistant = useAssistantStore()
    assistant.setProvider({
      async stream() {
        throw new Error('Anthropic error 401: invalid x-api-key')
      },
    })
    await assistant.send(platform, 'hi')
    expect(assistant.entries.at(-1)!.error).toContain('401')
    expect(assistant.busy).toBe(false)
  })
})
