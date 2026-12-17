import type { ChangeSummary, CircuitProblem, CommandRunner } from '@cirku/project-api'
import type { ProposedStep } from '@/types/assistant'

export interface ApplyResult {
  changes?: ChangeSummary
  /** Problems that appeared because of this change (not ones the project already had). */
  warnings: CircuitProblem[]
  /** A project change was made (so Undo has an undo step to take back). */
  projectChanged: boolean
  /** Custom parts this apply saved to My parts that did not exist before (Undo removes them). */
  savedPartIds: string[]
}

/** Steps that only describe something already done (the draft exists) and change nothing. */
const DISPLAY_ONLY = new Set(['create_custom_part'])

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
  hooks: { removeSavedPart?: (partId: string) => Promise<void> } = {},
): Promise<ApplyResult> {
  const saves = steps.filter((s) => s.name === 'save_custom_part_local')
  const docSteps = steps.filter(
    (s) => s.name !== 'save_custom_part_local' && !DISPLAY_ONLY.has(s.name),
  )
  if (saves.length === 0 && docSteps.length === 0) {
    return { warnings: [], projectChanged: false, savedPartIds: [] }
  }
  const before = new Set(checkBefore().map(problemKey))
  // Parts are saved first so the steps after them (add_device with the new part) can use them.
  const savedPartIds: string[] = []
  try {
    for (const save of saves) {
      const r = await runner.invoke(save.name, save.input, { author: 'ai' })
      const out = r.output as { partId: string; replaced: boolean }
      if (!out.replaced) savedPartIds.push(out.partId)
    }
    if (docSteps.length === 0) return { warnings: [], projectChanged: false, savedPartIds }
    const result = await runner.invoke(
      'batch',
      { steps: docSteps.map((s) => ({ name: s.name, input: s.input })) },
      { author: 'ai' },
    )
    const warnings = (result.warnings ?? []).filter((p) => !before.has(problemKey(p)))
    return { changes: result.changes, warnings, projectChanged: true, savedPartIds }
  } catch (error) {
    // All or nothing: a failed apply must not leave half-saved parts behind.
    for (const id of savedPartIds) await hooks.removeSavedPart?.(id)
    throw error
  }
}

/** The message sent back to the model after an apply that raised warnings (6.4). */
export function formatCheckFeedback(warnings: readonly CircuitProblem[]): string {
  const lines = warnings.map((w) => `- ${w.severity}: ${w.message}`)
  return `[Cirku electrical check after applying your changes]\n${lines.join('\n')}\nIf these come from your changes, propose a fix.`
}
