import { z } from 'zod'
import type { ProjectDocument } from '@cirku/project-format'

const entityChanges = z.object({
  added: z.array(z.string()),
  removed: z.array(z.string()),
  changed: z.array(z.string()),
})

/** What a read-write command changed, by id. Returned with every change (ADR-056). */
export const changeSummarySchema = z.object({
  parts: entityChanges,
  wires: entityChanges,
  devices: entityChanges,
  files: entityChanges,
  /** Other top-level areas that differ: name, environment, scene, dashboard. */
  other: z.array(z.string()),
})
export type ChangeSummary = z.infer<typeof changeSummarySchema>

function diffList<T>(before: readonly T[], after: readonly T[], key: (t: T) => string) {
  const prev = new Map(before.map((t) => [key(t), t]))
  const next = new Map(after.map((t) => [key(t), t]))
  return {
    added: [...next.keys()].filter((k) => !prev.has(k)),
    removed: [...prev.keys()].filter((k) => !next.has(k)),
    changed: [...next.keys()].filter(
      (k) => prev.has(k) && JSON.stringify(prev.get(k)) !== JSON.stringify(next.get(k)),
    ),
  }
}

export function diffProjects(before: ProjectDocument, after: ProjectDocument): ChangeSummary {
  const other: string[] = []
  if (before.name !== after.name) other.push('name')
  if (before.environment !== after.environment) other.push('environment')
  if (before.scene.models !== after.scene.models) other.push('scene.models')
  if (before.dashboard !== after.dashboard) other.push('dashboard')
  return {
    parts: diffList(before.parts, after.parts, (p) => p.id),
    wires: diffList(before.wires, after.wires, (w) => w.id),
    devices: diffList(before.devices, after.devices, (d) => d.partInstanceId),
    files: diffList(before.files, after.files, (f) => f.path),
    other,
  }
}

export function isEmptyChange(c: ChangeSummary): boolean {
  return (
    c.other.length === 0 &&
    [c.parts, c.wires, c.devices, c.files].every(
      (e) => e.added.length + e.removed.length + e.changed.length === 0,
    )
  )
}
