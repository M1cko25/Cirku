import type { Platform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import type { ProjectDocument } from '@cirku/project-format'

/**
 * Converts a local project to the document stored in `project_versions` and back.
 * Step 4.3 stores the document as is; step 4.4 moves binaries (room models, embedded custom
 * part packages) to Storage and leaves `cirku-asset:<path>` refs in their place.
 */
export async function toCloudDocument(
  _platform: Platform,
  _client: CirkuSupabase,
  doc: ProjectDocument,
  _ownerId: string,
  _projectId: string | null,
): Promise<ProjectDocument> {
  void [_ownerId, _projectId] // used from step 4.4
  return doc
}

export async function fromCloudDocument(_client: CirkuSupabase, doc: unknown): Promise<unknown> {
  return doc
}
