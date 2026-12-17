import type { ContextChipId } from '@/types/assistant'

/** Plain data the chips are built from; the store fills it from the editor, so this stays testable. */
export interface ContextSnapshot {
  selection: { id: string; name: string; partId: string; properties: Record<string, unknown> }[]
  wiring: { id: string; from: string; to: string }[]
  parts: { id: string; partId: string; name: string }[]
  serial: string[]
  terminal: string[]
  problems: { severity: string; message: string; file?: string; line?: number; source?: string }[]
  code: { path: string; content: string }[]
}

const SERIAL_LINES = 200
const MAX_CODE_CHARS = 8000

function section(title: string, body: string): string {
  return `## ${title}\n${body}`
}

/** The text sent with the user's message for each chip that is switched on. */
export function buildContext(snapshot: ContextSnapshot, chips: readonly ContextChipId[]): string {
  const out: string[] = []
  out.push(
    section(
      'Parts in the project',
      snapshot.parts.map((p) => `- ${p.id} (${p.partId}) "${p.name}"`).join('\n') || '(none)',
    ),
  )
  for (const chip of chips) {
    if (chip === 'selection') {
      out.push(
        section(
          'Selected',
          snapshot.selection
            .map((s) => `- ${s.id} (${s.partId}) "${s.name}" ${JSON.stringify(s.properties)}`)
            .join('\n') || '(nothing selected)',
        ),
      )
    } else if (chip === 'wiring') {
      out.push(
        section(
          'Wiring',
          snapshot.wiring.map((w) => `- ${w.from} -> ${w.to}`).join('\n') || '(no wires)',
        ),
      )
    } else if (chip === 'serial') {
      out.push(
        section(
          `Serial (last ${SERIAL_LINES} lines)`,
          snapshot.serial.slice(-SERIAL_LINES).join('\n') || '(empty)',
        ),
      )
    } else if (chip === 'terminal') {
      out.push(section('Terminal', snapshot.terminal.slice(-SERIAL_LINES).join('\n') || '(empty)'))
    } else if (chip === 'compile') {
      const errors = snapshot.problems.filter(
        (p) => p.source === 'compiler' || p.severity === 'error',
      )
      out.push(
        section(
          'Compile errors and problems',
          errors
            .map(
              (p) =>
                `- ${p.severity}${p.file ? ` ${p.file}${p.line ? `:${p.line}` : ''}` : ''}: ${p.message}`,
            )
            .join('\n') || '(none)',
        ),
      )
    } else if (chip === 'code') {
      out.push(
        section(
          'Code',
          snapshot.code
            .map((f) => `### ${f.path}\n${f.content.slice(0, MAX_CODE_CHARS)}`)
            .join('\n\n') || '(no code files)',
        ),
      )
    }
  }
  return `<context>\n${out.join('\n\n')}\n</context>`
}

export const CHIP_LABELS: Record<ContextChipId, string> = {
  selection: 'Selection',
  wiring: 'Wiring',
  serial: 'Serial (last 200 lines)',
  terminal: 'Terminal',
  compile: 'Compile errors',
  code: 'Code',
}
