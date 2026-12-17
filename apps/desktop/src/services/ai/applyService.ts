import type { ChangeSummary, CircuitProblem, CommandRunner } from '@cirku/project-api'
import type { ProposedStep } from '@/types/assistant'

export interface ApplyResult {
  changes?: ChangeSummary
  /** Problems that appeared because of this change (not ones the project already had). */
  warnings: CircuitProblem[]
}

const problemKey = (p: CircuitProblem) => `${p.severity}|${p.message}`

/**
 * Applies the chosen steps as ONE `batch` command by author `ai`: one undo step, one history
 * entry, and nothing changes if any step fails (steps 6.3, 6.6). The rule checks (6.4) run inside
 * the runner after the change; only warnings that are new are reported.
 */
export async function applySteps(
  runner: CommandRunner,
  steps: readonly ProposedStep[],
  checkBefore: () => CircuitProblem[],
): Promise<ApplyResult> {
  if (steps.length === 0) return { warnings: [] }
  const before = new Set(checkBefore().map(problemKey))
  const result = await runner.invoke(
    'batch',
    { steps: steps.map((s) => ({ name: s.name, input: s.input })) },
    { author: 'ai' },
  )
  const warnings = (result.warnings ?? []).filter((p) => !before.has(problemKey(p)))
  return { changes: result.changes, warnings }
}

/** The message sent back to the model after an apply that raised warnings (6.4). */
export function formatCheckFeedback(warnings: readonly CircuitProblem[]): string {
  const lines = warnings.map((w) => `- ${w.severity}: ${w.message}`)
  return `[Cirku electrical check after applying your changes]\n${lines.join('\n')}\nIf these come from your changes, propose a fix.`
}
