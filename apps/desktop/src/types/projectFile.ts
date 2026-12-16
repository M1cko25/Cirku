import type { ProjectDocument } from '@cirku/project-format'

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error'

export interface RecentFileEntry {
  path: string
  name: string
  folder: string
  openedAt: string
  /** True when the file was moved or deleted since it was last opened. */
  missing?: boolean
}

export interface RecoverySnapshot {
  savedAt: string
  sourcePath: string | null
  project: ProjectDocument
}

export type OpenFileErrorKind = 'newer-version' | 'damaged' | 'read-failed'

export interface OpenFileError {
  kind: OpenFileErrorKind
  title: string
  message: string
  detail?: string
}

export type UnsavedPromptChoice = 'save' | 'dont-save' | 'cancel'

export interface UnsavedPromptState {
  projectName: string
  resolve: (choice: UnsavedPromptChoice) => void
}

export interface MissingRecentPromptState {
  entry: RecentFileEntry
}

/** A shared project opened from cirku://open/<slug> (step 4.5). */
export interface ReadOnlyShareInfo {
  slug: string
  title: string
  ownerName: string
}
