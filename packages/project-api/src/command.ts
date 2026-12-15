import type { z } from 'zod'
import type { ProjectDocument } from '@cirku/project-format'

export type CommandGroup = 'inspect' | 'build' | 'code' | 'run' | 'observe' | 'world' | 'test'

/** A call to a command by name: what the UI, the assistant and MCP send. Serialisable. */
export interface Invocation {
  name: string
  input: unknown
}

export interface ExecuteResult<O> {
  project: ProjectDocument
  output: O
  /** The call that undoes this one. Required when the command mutates the project. */
  inverse?: Invocation
}

export class CommandError extends Error {}

export interface CommandDef<S extends z.ZodType = z.ZodType, O = unknown> {
  /** snake_case, stable: AI clients call it by this name. */
  name: string
  /** Written for an AI reader: what it does, when to use it. */
  description: string
  group: CommandGroup
  mutates: boolean
  costly: boolean
  input: S
  /** Pure: returns a new document, never changes the one it gets. */
  execute(project: ProjectDocument, input: z.infer<S>): ExecuteResult<O>
}

export function defineCommand<S extends z.ZodType, O>(def: CommandDef<S, O>): CommandDef<S, O> {
  return def
}
