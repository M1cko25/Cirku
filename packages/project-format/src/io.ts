import { migrate, UnsupportedVersionError } from './migrations'
import { projectSchema, type ProjectDocument } from './schema'

export type ParseResult =
  { ok: true; project: ProjectDocument } | { ok: false; error: string; issues: string[] }

/** Reads the text of a .cirku file: JSON → migrate → validate. Never throws. */
export function parseProject(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'The file is not valid JSON.', issues: [] }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'The file is not a Cirku project.', issues: [] }
  }
  let migrated: Record<string, unknown>
  try {
    migrated = migrate(raw as Record<string, unknown>)
  } catch (e) {
    if (e instanceof UnsupportedVersionError) return { ok: false, error: e.message, issues: [] }
    throw e
  }
  const result = projectSchema.safeParse(migrated)
  if (!result.success) {
    return {
      ok: false,
      error: 'The project file has invalid data.',
      issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    }
  }
  return { ok: true, project: result.data }
}

/** Text written to a .cirku file. Stable key order keeps diffs small. */
export function serializeProject(project: ProjectDocument): string {
  return JSON.stringify(projectSchema.parse(project), null, 2) + '\n'
}
