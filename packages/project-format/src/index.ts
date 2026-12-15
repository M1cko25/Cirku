/** Current version of the .cirku project document. The zod schema arrives in step 1.1. */
export const PROJECT_FORMAT_VERSION = 1

export interface ProjectDocument {
  formatVersion: number
  name: string
  devices: unknown[]
  parts: unknown[]
  wires: unknown[]
}

export function createEmptyProject(name = 'Untitled'): ProjectDocument {
  return { formatVersion: PROJECT_FORMAT_VERSION, name, devices: [], parts: [], wires: [] }
}
