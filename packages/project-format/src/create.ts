import { PROJECT_SCHEMA_VERSION, type ProjectDocument, type Transform } from './schema'

export const IDENTITY_TRANSFORM: Transform = {
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: 1,
}

export interface CreateProjectOptions {
  name?: string
  /** Supply id and time so tests and the sim stay deterministic. */
  id: string
  now: string
}

export function createEmptyProject(options: CreateProjectOptions): ProjectDocument {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: options.id,
    name: options.name ?? 'Untitled',
    createdAt: options.now,
    updatedAt: options.now,
    parts: [],
    devices: [],
    wires: [],
    scene: {
      camera: { preset: 'orbit', position: [0.35, 0.3, 0.35], target: [0, 0, 0] },
      gridSnapM: 0.005,
    },
    environment: { temperatureC: 25, humidityPct: 50, lightLux: 300 },
    files: [],
  }
}
