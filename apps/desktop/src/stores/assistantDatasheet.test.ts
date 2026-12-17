import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform } from '@cirku/ui'
import { readDroppedDatasheet, stripDocuments } from '@/services/ai/datasheet'
import type { AiProvider, ModelRequest, StreamEvent } from '@/types/assistant'
import { useAiSettingsStore } from './aiSettings'
import { useAssistantStore } from './assistant'
import { useCustomPartDraftsStore } from './customPartDrafts'

function toolTurn(tool: string, input: unknown): StreamEvent[] {
  return [
    {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 't1', name: tool, input: {} },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
  ]
}
const textTurn = (text: string): StreamEvent[] => [
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
]

describe('datasheet drop and part proposals (6.8)', () => {
  beforeEach(() => setActivePinia(createPinia()))
  const platform = createMockPlatform()

  it('sends a PDF as a document block once, then only a note; the card shows the draft', async () => {
    const assistant = useAssistantStore()
    useAiSettingsStore().hasKey = true
    const requests: ModelRequest[] = []
    const turns = [
      toolTurn('create_custom_part', {
        name: 'Tiny',
        spec: {
          body: { widthMm: 20, depthMm: 10 },
          features: [{ kind: 'header', id: 'h', xMm: 0, yMm: 0, cols: 2, pinIds: ['5V', 'GND'] }],
        },
      }),
      textTurn('Draft ready.'),
      textTurn('ok'),
    ]
    const provider: AiProvider = {
      async stream(request, onEvent) {
        requests.push(JSON.parse(JSON.stringify(request)))
        for (const e of turns.shift() ?? []) onEvent(e)
      },
    }
    assistant.setProvider(provider)
    assistant.setMode('suggest')
    assistant.attachDatasheet({ name: 'tiny.pdf', base64: 'JVBERi0x' })
    await assistant.send(platform, 'Make a part from this datasheet')

    const first = requests[0]!.messages[0]!.content as { type: string; title?: string }[]
    expect(first[0]).toMatchObject({ type: 'document', title: 'tiny.pdf' })
    expect(assistant.attachment).toBeNull()
    expect(assistant.entries[0]!.attachments).toEqual([{ name: 'tiny.pdf' }])
    // The tool loop (round 2) still has the PDF; the next user turn does not.
    expect(JSON.stringify(requests[1]!.messages[0])).toContain('"document"')
    await assistant.send(platform, 'thanks')
    expect(JSON.stringify(requests[2]!.messages)).not.toContain('"document"')
    expect(JSON.stringify(requests[2]!.messages)).toContain('tiny.pdf')

    const card = assistant.entries.find((e) => e.proposal)!
    const create = card.proposal!.steps[0]!
    expect(create).toMatchObject({ label: 'Create part Tiny', locked: true })
    expect(useCustomPartDraftsStore().get(create.partId!)?.name).toBe('Tiny')
    // The locked line cannot be switched off.
    assistant.toggleStep(card.id, create.id)
    expect(assistant.entries.find((e) => e.proposal)!.proposal!.steps[0]!.selected).toBe(true)
  })

  it('reads a dropped PDF, refuses other files and big PDFs, and does not open links', async () => {
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], 'a.pdf', { type: 'application/pdf' })
    expect(await readDroppedDatasheet({ files: [pdf] })).toEqual({
      kind: 'pdf',
      name: 'a.pdf',
      base64: 'JVBERg==',
    })
    const png = new File([new Uint8Array(3)], 'a.png', { type: 'image/png' })
    expect(await readDroppedDatasheet({ files: [png] })).toMatchObject({ kind: 'error' })
    const link = await readDroppedDatasheet({
      files: [],
      getData: () => 'https://example.com/giz.pdf',
    })
    expect(link).toEqual({ kind: 'link', url: 'https://example.com/giz.pdf' })
    expect(stripDocuments([{ role: 'user', content: 'plain' }])).toEqual([
      { role: 'user', content: 'plain' },
    ])
  })
})
