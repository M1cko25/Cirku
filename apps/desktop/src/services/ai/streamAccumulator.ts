import type { ApiBlock, StreamEvent } from '@/types/assistant'

export interface TurnResult {
  content: ApiBlock[]
  stopReason: string | null
  /** tool_use ids whose arguments were not valid JSON (stream cut off). */
  invalidToolUseIds: string[]
}

/**
 * Builds a message from Messages API stream events. Blocks are kept as the API sent them
 * (thinking blocks and signatures included) so the reply can be sent back unchanged.
 */
export function createStreamAccumulator(onText?: (delta: string) => void) {
  const blocks: ApiBlock[] = []
  const partialJson = new Map<number, string>()
  let stopReason: string | null = null
  const invalid: string[] = []

  return {
    push(event: StreamEvent): void {
      switch (event.type) {
        case 'content_block_start': {
          const block = event.content_block as ApiBlock
          const copy: ApiBlock = { ...block }
          if (copy.type === 'text') copy.text = String(copy.text ?? '')
          if (copy.type === 'tool_use') copy.input = {}
          blocks[event.index as number] = copy
          break
        }
        case 'content_block_delta': {
          const index = event.index as number
          const block = blocks[index]
          const delta = event.delta as { type: string; [key: string]: unknown }
          if (!block) break
          if (delta.type === 'text_delta') {
            const text = String(delta.text ?? '')
            block.text = String(block.text ?? '') + text
            if (text) onText?.(text)
          } else if (delta.type === 'input_json_delta') {
            partialJson.set(
              index,
              (partialJson.get(index) ?? '') + String(delta.partial_json ?? ''),
            )
          } else if (delta.type === 'thinking_delta') {
            block.thinking = String(block.thinking ?? '') + String(delta.thinking ?? '')
          } else if (delta.type === 'signature_delta') {
            block.signature = String(delta.signature ?? '')
          }
          break
        }
        case 'content_block_stop': {
          const index = event.index as number
          const block = blocks[index]
          const json = partialJson.get(index)
          if (block?.type === 'tool_use') {
            try {
              block.input = json ? JSON.parse(json) : {}
            } catch {
              block.input = {}
              invalid.push(String(block.id))
            }
          }
          break
        }
        case 'message_delta': {
          const delta = event.delta as { stop_reason?: string | null } | undefined
          if (delta?.stop_reason) stopReason = delta.stop_reason
          break
        }
        case 'error': {
          const error = event.error as { message?: string } | undefined
          throw new Error(error?.message ?? 'The model stream failed.')
        }
      }
    },
    finish(): TurnResult {
      return { content: blocks.filter(Boolean), stopReason, invalidToolUseIds: invalid }
    },
  }
}
