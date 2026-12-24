import type { ProjectDocument } from '@cirku/project-format'
import { projectTemplates } from '@/services/templates'

/** What makes a project someone's own: its parts, wires and code. */
const fingerprint = (doc: ProjectDocument) =>
  JSON.stringify([
    doc.parts.map((p) => [p.id, p.partId, p.properties]),
    doc.wires.map((w) => [w.from, w.to]),
    doc.files.map((f) => [f.path, f.content.trim()]),
  ])

/** The name of the starter template this project still is, or null. */
export function matchingTemplate(doc: ProjectDocument): string | null {
  const own = fingerprint(doc)
  const same = projectTemplates.find((t) => {
    try {
      return fingerprint(t.build({ id: doc.id, now: doc.createdAt })) === own
    } catch {
      return false
    }
  })
  return same?.meta.name ?? null
}
