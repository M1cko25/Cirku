import { z } from 'zod'
import type { ProjectDocument } from '@cirku/project-format'

export type CommandGroup = 'inspect' | 'build' | 'code' | 'run' | 'observe' | 'world' | 'test'

/** Who made a change. `ai` entries are marked in the history (ADR-056). */
export type Author = 'user' | 'ai'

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

/** Fields every command has, document or host. This is what the JSON Schema list is built from. */
export interface CommandMeta {
  /** snake_case, stable: AI clients call it by this name. */
  name: string
  /** Written for an AI reader: what it does, when to use it. */
  description: string
  group: CommandGroup
  /** Changes the project document (so it lands in undo history). */
  mutates: boolean
  /** False = may change the app or the simulation (run, compile) or the project. */
  readOnly: boolean
  /** Slow or heavy: clients should rate-limit it. */
  costly: boolean
  input: z.ZodType
  output: z.ZodType
}

export interface CommandDef<S extends z.ZodType = z.ZodType, O = unknown> extends CommandMeta {
  kind: 'document'
  input: S
  /** Pure: returns a new document, never changes the one it gets. */
  execute(project: ProjectDocument, input: z.infer<S>): ExecuteResult<O>
}

const ANY_OUTPUT = z.record(z.string(), z.unknown())

type DocumentCommandSpec<S extends z.ZodType, O> = Omit<
  CommandDef<S, O>,
  'kind' | 'readOnly' | 'output'
> & { output?: z.ZodType }

export function defineCommand<S extends z.ZodType, O>(
  def: DocumentCommandSpec<S, O>,
): CommandDef<S, O> {
  return { kind: 'document', readOnly: !def.mutates, ...def, output: def.output ?? ANY_OUTPUT }
}

/** What a host command can see besides the host: the current document. */
export interface HostContext {
  project: ProjectDocument
  /** Runner memory that outlives one call (the last test report). */
  state: { lastTestReport: unknown }
}

/**
 * A command that acts on the running app (simulation, compiler, viewport) instead of the document.
 * It talks to the app only through the `ProjectHost` the adapter provides.
 */
export interface HostCommandDef<S extends z.ZodType = z.ZodType, O = unknown> extends CommandMeta {
  kind: 'host'
  input: S
  execute(host: ProjectHost, input: z.infer<S>, ctx: HostContext): Promise<O> | O
}

export function defineHostCommand<S extends z.ZodType, O>(
  def: Omit<HostCommandDef<S, O>, 'kind' | 'mutates'>,
): HostCommandDef<S, O> {
  return { kind: 'host', mutates: false, ...def }
}

export type AnyCommandDef = CommandDef | HostCommandDef

// The host contract lives in host.ts; imported here as a type only to avoid a cycle at runtime.
import type { ProjectHost } from './host'
export type { ProjectHost }
