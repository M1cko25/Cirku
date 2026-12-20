import type { Author, HostContext } from './command'
import { CommandError } from './command'
import type { ChangeSummary } from './changes'
import type { ProjectApi } from './api'
import type { CircuitProblem, ProjectHost } from './host'
import { commandAliases } from './outputs'
import { USER_ONLY_COMMANDS, registry } from './registry'

export type AccessMode = 'read' | 'read-write'

export interface InvokeResult<O = unknown> {
  name: string
  output: O
  /** Set for commands that changed the document; each is one undo step. */
  changes?: ChangeSummary
  undoable: boolean
  /** Rule-check problems after an AI change (shorts, 5 V into 3.3 V, LED without resistor...). */
  warnings?: CircuitProblem[]
}

export interface RunnerOptions {
  api: ProjectApi
  host: ProjectHost
  /** `read` rejects every command that is not read-only (MCP read-only mode). Default read-write. */
  access?: AccessMode
  /** Return a reason to refuse a document change (project read-only, simulation running). */
  guardChange?: (name: string) => string | null
}

export interface CommandRunner {
  /** Validates input, runs the command, validates output. Throws CommandError on a bad call. */
  invoke(name: string, input?: unknown, options?: { author?: Author }): Promise<InvokeResult>
}

function describeIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .map((i) => `${i.path.map(String).join('.') || '(input)'}: ${i.message}`)
    .join('; ')
}

/**
 * The one entry point for the assistant and the MCP server (the UI may use it too): calls any
 * command by name, document or host, with the same validation and the same result shape.
 */
export function createCommandRunner(options: RunnerOptions): CommandRunner {
  const { api, host, access = 'read-write', guardChange } = options
  const state: HostContext['state'] = { lastTestReport: null }

  return {
    async invoke(requested, input = {}, opts) {
      const name = commandAliases[requested] ?? requested
      const def = registry.get(name)
      if (!def || USER_ONLY_COMMANDS.has(name)) {
        throw new CommandError(`Unknown command "${requested}".`)
      }
      if (access === 'read' && !def.readOnly) {
        throw new CommandError(`${name} changes things, and this connection is read-only.`)
      }
      if (def.kind === 'document' && def.mutates) {
        const reason = guardChange?.(name)
        if (reason) throw new CommandError(reason)
      }
      const author = opts?.author ?? 'user'
      const parsed = def.input.safeParse(input)
      if (!parsed.success) {
        throw new CommandError(`Invalid input for ${name}: ${describeIssues(parsed.error)}`)
      }

      let output: unknown
      let changes: ChangeSummary | undefined
      let undoable = false
      if (def.kind === 'document') {
        const result = api.run(name, parsed.data, { author })
        output = result.output
        undoable = result.undoable
        if (def.mutates) changes = result.changes
      } else {
        output = await def.execute(host, parsed.data, { project: api.project, state })
      }

      const checked = def.output.safeParse(output)
      if (!checked.success) {
        throw new CommandError(
          `${name} returned an unexpected result: ${describeIssues(checked.error)}`,
        )
      }

      const result: InvokeResult = { name, output: checked.data, undoable }
      if (changes) result.changes = changes
      if (author === 'ai' && undoable) {
        const problems = host.checkCircuit()
        if (problems.length > 0) result.warnings = problems
      }
      return result
    },
  }
}
