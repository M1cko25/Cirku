import { listCommandSchemas, registry } from '@cirku/project-api'
import type { AssistantMode, ToolDefinition } from '@/types/assistant'

export type ToolClass = 'read' | 'change' | 'blocked'

/** Commands the assistant never calls itself: it proposes changes as steps, and the user runs apps. */
const HIDDEN = new Set(['batch', 'restore_part', 'screenshot_view'])

/**
 * `read`: runs directly (inspect, observe). `change`: edits the project document, so it becomes a
 * proposed step. `blocked`: run, compile and other commands that act on the app.
 */
export function classifyCommand(name: string): ToolClass {
  const def = registry.get(name)
  if (!def || HIDDEN.has(name)) return 'blocked'
  if (def.readOnly) return 'read'
  if (def.kind === 'document' && def.mutates) return 'change'
  return 'blocked'
}

/** The tool list for a mode: Explain gets read-only tools, Suggest adds the changing ones. */
export function buildTools(mode: AssistantMode): ToolDefinition[] {
  return listCommandSchemas()
    .filter((c) => {
      const kind = classifyCommand(c.name)
      return kind === 'read' || (kind === 'change' && mode === 'suggest')
    })
    .map((c) => {
      const inputSchema = { ...c.inputSchema }
      delete inputSchema.$schema
      return {
        name: c.name,
        description: c.readOnly
          ? c.description
          : `${c.description} (Does not run: it is added to the proposed change card.)`,
        input_schema: inputSchema,
      }
    })
}

export function buildSystemPrompt(mode: AssistantMode): string {
  const common = [
    'You are the assistant inside Cirku, a 3D IoT simulator where people build circuits with boards, sensors and a network, and write firmware for them.',
    'Answer briefly and concretely, in plain words, for someone learning electronics. Use pin and part names exactly as the project does; wrap part ids and pin names in backticks.',
    'The user message starts with a <context> block of what they can see. Use the read tools when you need more; do not guess about the project.',
  ]
  if (mode === 'explain') {
    return [
      ...common,
      'You are in Explain mode: you can look but you cannot change the project. If a change is needed, describe it and tell the user to switch to Suggest mode.',
    ].join('\n')
  }
  return [
    ...common,
    'You are in Suggest mode. Changing tools do NOT run: each call is added to a proposed change card that the user reviews and applies, so later steps cannot see the effects of earlier ones.',
    'Therefore always give every new part an explicit id (for example "led1") and refer to that id in the wiring and property steps that follow. Order steps so each depends only on earlier steps.',
    'Prefer a few clear steps. After calling the changing tools, end with one or two sentences saying what the card does and why. If the user reports electrical warnings after applying, propose a fix.',
  ].join('\n')
}
