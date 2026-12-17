import { registry, type CommandRunner } from '@cirku/project-api'
import type { ProjectDocument } from '@cirku/project-format'
import type {
  AiProvider,
  ApiBlock,
  ApiMessage,
  AssistantMode,
  ProposedStep,
} from '@/types/assistant'
import { describeStep } from './assistantSteps'
import { buildSystemPrompt, buildTools, classifyCommand } from './assistantTools'
import { createStreamAccumulator } from './streamAccumulator'

const MAX_ROUNDS = 12
const MAX_TOKENS = 16000
const MAX_RESULT_CHARS = 20000

export interface TurnOptions {
  provider: AiProvider
  runner: CommandRunner
  model: string
  mode: AssistantMode
  /** Messages so far, ending with the user's new message. Not changed. */
  history: ApiMessage[]
  project: () => ProjectDocument
  onText?: (delta: string) => void
  signal?: AbortSignal
}

export interface TurnResult {
  /** New messages to append to the history (assistant turns and tool results). */
  messages: ApiMessage[]
  /** Changing commands the model asked for, in order. Nothing has been applied. */
  steps: ProposedStep[]
  text: string
}

function clip(text: string): string {
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n…(cut off)` : text
}

function errorResult(id: string, message: string): ApiBlock {
  return { type: 'tool_result', tool_use_id: id, content: message, is_error: true }
}

/**
 * One assistant turn: streams the model's answer and runs its tool calls until it stops.
 * Read-only commands run now; changing commands are only collected (Suggest mode), so the
 * user decides what is applied (ADR-058).
 */
export async function runAssistantTurn(options: TurnOptions): Promise<TurnResult> {
  const { provider, runner, model, mode, project, signal } = options
  const tools = buildTools(mode)
  const system = buildSystemPrompt(mode)
  const messages: ApiMessage[] = []
  const steps: ProposedStep[] = []
  let text = ''

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const accumulator = createStreamAccumulator((delta) => {
      text += delta
      options.onText?.(delta)
    })
    await provider.stream(
      {
        model,
        max_tokens: MAX_TOKENS,
        system,
        tools,
        messages: [...options.history, ...messages],
      },
      (event) => accumulator.push(event),
      signal,
    )
    if (signal?.aborted) break
    const turn = accumulator.finish()
    messages.push({ role: 'assistant', content: turn.content })

    const calls = turn.content.filter((b) => b.type === 'tool_use')
    if (turn.stopReason !== 'tool_use' || calls.length === 0) {
      if (turn.stopReason === 'max_tokens') {
        text += '\n\n(The answer was cut off because it got too long.)'
        options.onText?.('\n\n(The answer was cut off because it got too long.)')
      }
      break
    }

    const results: ApiBlock[] = []
    for (const call of calls) {
      const id = String(call.id)
      const name = String(call.name)
      if (turn.invalidToolUseIds.includes(id)) {
        results.push(errorResult(id, 'The arguments were cut off. Call the tool again.'))
        continue
      }
      const kind = classifyCommand(name)
      if (kind === 'blocked') {
        results.push(errorResult(id, `${name} is not available to the assistant.`))
      } else if (kind === 'change' && mode === 'explain') {
        results.push(
          errorResult(
            id,
            'Explain mode cannot change the project. Tell the user to switch to Suggest mode.',
          ),
        )
      } else if (kind === 'change') {
        const parsed = registry.get(name)?.input.safeParse(call.input)
        if (!parsed?.success) {
          const why = parsed?.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')
          results.push(errorResult(id, `Invalid input for ${name}: ${why ?? 'unknown'}`))
          continue
        }
        const described = describeStep(name, call.input, project())
        steps.push({
          id: `step-${steps.length + 1}`,
          name,
          input: call.input,
          selected: true,
          ...described,
        })
        results.push({
          type: 'tool_result',
          tool_use_id: id,
          content: `Queued as step ${steps.length} on the change card. It is NOT applied yet; the user decides.`,
        })
      } else {
        try {
          const result = await runner.invoke(name, call.input, { author: 'ai' })
          results.push({
            type: 'tool_result',
            tool_use_id: id,
            content: clip(JSON.stringify(result.output)),
          })
        } catch (error) {
          results.push(errorResult(id, error instanceof Error ? error.message : String(error)))
        }
      }
    }
    messages.push({ role: 'user', content: results })
  }
  return { messages, steps, text }
}
