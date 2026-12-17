import type { ProjectDocument } from '@cirku/project-format'
import type { ProposedStep, StepKind } from '@/types/assistant'

interface Described {
  label: string
  kind: StepKind
  code?: ProposedStep['code']
}

type Input = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function pinText(pin: unknown): string {
  if (pin && typeof pin === 'object') {
    const p = pin as Input
    return `${str(p.partInstanceId)}.${str(p.pinId)}`
  }
  return str(pin)
}

function countLines(text: string): string[] {
  return text === '' ? [] : text.split('\n')
}

/** Lines added and removed (multiset difference; enough for a "+12 −3" summary). */
export function countLineChanges(
  before: string,
  after: string,
): { added: number; removed: number } {
  const counts = new Map<string, number>()
  for (const line of countLines(before)) counts.set(line, (counts.get(line) ?? 0) + 1)
  let added = 0
  for (const line of countLines(after)) {
    const n = counts.get(line) ?? 0
    if (n > 0) counts.set(line, n - 1)
    else added++
  }
  let removed = 0
  for (const n of counts.values()) removed += n
  return { added, removed }
}

/** Plain-words description of a changing command, with a kind for the step icon. */
export function describeStep(
  name: string,
  rawInput: unknown,
  project: ProjectDocument,
  draftName?: (partId: string) => string | undefined,
): Described {
  const input = (rawInput ?? {}) as Input
  switch (name) {
    case 'add_part':
      return {
        kind: 'part',
        label: `Add ${str(input.partId)}${input.id ? ` as ${str(input.id)}` : ''}`,
      }
    case 'add_device':
      return { kind: 'part', label: `Add board ${str(input.partId)} with firmware` }
    case 'remove_part':
      return { kind: 'part', label: `Remove ${str(input.id ?? input.partInstanceId)}` }
    case 'move_part':
      return { kind: 'part', label: `Move ${str(input.id ?? input.partInstanceId)}` }
    case 'rename_part':
      return {
        kind: 'part',
        label: `Rename ${str(input.id ?? input.partInstanceId)} to "${str(input.name)}"`,
      }
    case 'duplicate_part':
      return { kind: 'part', label: `Duplicate ${str(input.sourceId)} as ${str(input.newId)}` }
    case 'set_part_property':
      return {
        kind: 'setting',
        label: `Set ${str(input.id ?? input.partInstanceId)} ${str(input.key ?? input.property)} to ${JSON.stringify(input.value)}`,
      }
    case 'add_wire':
      return { kind: 'wire', label: `Wire ${pinText(input.from)} → ${pinText(input.to)}` }
    case 'connect_pins':
      return { kind: 'wire', label: `Wire ${pinText(input.from)} → ${pinText(input.to)}` }
    case 'remove_wire':
      return { kind: 'wire', label: `Remove wire ${str(input.id)}` }
    case 'write_file': {
      const path = str(input.path)
      const after = str(input.content)
      const before = project.files.find((f) => f.path === path)?.content ?? ''
      const { added, removed } = countLineChanges(before, after)
      const verb =
        before === '' && !project.files.some((f) => f.path === path) ? 'Create' : 'Replace'
      return {
        kind: 'code',
        label: `${verb} ${path} (+${added} −${removed} lines)`,
        code: { path, added, removed, before, after },
      }
    }
    case 'save_custom_part_local': {
      const id = str(input.partId)
      return { kind: 'part', label: `Save "${draftName?.(id) ?? id}" to My parts` }
    }
    case 'rename_project':
      return { kind: 'setting', label: `Rename project to "${str(input.name)}"` }
    default:
      return { kind: 'other', label: name.replace(/_/g, ' ') }
  }
}
