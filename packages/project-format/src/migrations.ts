import { PROJECT_SCHEMA_VERSION } from './schema'

/** Each entry upgrades a document from version `from` to `from + 1`. */
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>
const migrations: Record<number, Migration> = {
  // 1 -> 2 (9.10, ADR-091): parts may carry a `mount`. Old files have no mounted boards, so only
  // the version changes.
  1: (doc) => ({ ...doc, schemaVersion: 2 }),
}

export class UnsupportedVersionError extends Error {}

/** Brings an older document up to the current schema version. Newer versions are refused. */
export function migrate(doc: Record<string, unknown>): Record<string, unknown> {
  let version = doc.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new UnsupportedVersionError('This file has no valid schemaVersion.')
  }
  if (version > PROJECT_SCHEMA_VERSION) {
    throw new UnsupportedVersionError(
      `This project was saved by a newer Cirku (format ${version}). Update Cirku to open it.`,
    )
  }
  let current = doc
  while (version < PROJECT_SCHEMA_VERSION) {
    const step = migrations[version]
    if (!step) throw new UnsupportedVersionError(`No migration from format ${version}.`)
    current = step(current)
    version += 1
  }
  return current
}
