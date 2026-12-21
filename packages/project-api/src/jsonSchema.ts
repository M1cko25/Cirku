import { z } from 'zod'
import { USER_ONLY_COMMANDS, commands } from './registry'
import { commandAliases } from './outputs'
import type { CommandGroup } from './command'

export interface CommandJsonSchema {
  name: string
  description: string
  group: CommandGroup
  readOnly: boolean
  costly: boolean
  /** Other names that call this command (the names in Architecture.md's table). */
  aliases: string[]
  /** JSON Schema (draft 2020-12) of the arguments: MCP tool `inputSchema`. */
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
}

function toJson(schema: z.ZodType, io: 'input' | 'output'): Record<string, unknown> {
  return z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>
}

/**
 * Every command as JSON Schema, for the built-in assistant's tool list and the local MCP
 * server (6.5). Commands the AI should not call directly (restore_part, restore_mount) are left out.
 */
export function listCommandSchemas(): CommandJsonSchema[] {
  const internal = new Set(['restore_part', 'restore_mount', ...USER_ONLY_COMMANDS])
  return commands
    .filter((c) => !internal.has(c.name))
    .map((c) => ({
      name: c.name,
      description: c.description,
      group: c.group,
      readOnly: c.readOnly,
      costly: c.costly,
      aliases: Object.entries(commandAliases)
        .filter(([, target]) => target === c.name)
        .map(([alias]) => alias),
      inputSchema: toJson(c.input, 'input'),
      outputSchema: toJson(c.output, 'output'),
    }))
}
