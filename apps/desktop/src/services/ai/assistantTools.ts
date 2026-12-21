import { listCommandSchemas, registry } from '@cirku/project-api'
import type { AssistantMode, ToolDefinition } from '@/types/assistant'

export type ToolClass = 'read' | 'change' | 'blocked'

/** Commands the assistant never calls itself: it proposes changes as steps, and the user runs apps. */
const HIDDEN = new Set([
  'batch',
  'restore_part',
  'restore_mount',
  'screenshot_view',
  'upload_custom_part',
])

/** Saving a part is proposed on the card like a document change; it runs when the user applies (6.8). */
const PROPOSED_HOST_COMMANDS = new Set(['save_custom_part_local'])

/** Making a part draft needs Suggest mode (Explain only answers). The draft is not saved anywhere. */
export const PART_MAKING_COMMANDS = new Set([
  'create_custom_part',
  'validate_custom_part',
  'preview_custom_part',
])

/**
 * `read`: runs directly (inspect, observe). `change`: edits the project document, so it becomes a
 * proposed step. `blocked`: run, compile and other commands that act on the app.
 */
export function classifyCommand(name: string): ToolClass {
  const def = registry.get(name)
  if (!def || HIDDEN.has(name)) return 'blocked'
  if (PROPOSED_HOST_COMMANDS.has(name)) return 'change'
  if (def.readOnly) return 'read'
  if (def.kind === 'document' && def.mutates) return 'change'
  return 'blocked'
}

/** The tool list for a mode: Explain gets read-only tools, Suggest adds the changing ones. */
export function buildTools(mode: AssistantMode): ToolDefinition[] {
  return listCommandSchemas()
    .filter((c) => {
      const kind = classifyCommand(c.name)
      if (mode === 'explain' && PART_MAKING_COMMANDS.has(c.name)) return false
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
    'To make a part the library lacks (a board like the gizDuino, a sensor module) from a datasheet the user gave: read get_part_spec_schema, call create_custom_part (a module with its own logic can pass a JavaScript `script` instead of basedOn; Cirku test-runs it in a sandbox and reports pins it read or drove; for a board set basedOn to its MCU twin, e.g. "uno" for an ATmega328P/644 Uno-compatible, so Blink runs on it), fix every error validate_custom_part reports, look at preview_custom_part, then call save_custom_part_local and use the part id it needs in add_device. Only use facts from the datasheet or the user; if a pin or size is missing, say so instead of guessing. The user decides on the card; saving goes to My parts on their PC and nothing is uploaded.',
    'Before you place parts on a breadboard or wire them, read get_building_guide once: it gives exact hole coordinates, rail numbering and which parts seat in holes.',
    'Prefer a few clear steps. After calling the changing tools, end with one or two sentences saying what the card does and why. If the user reports electrical warnings after applying, propose a fix.',
  ].join('\n')
}
