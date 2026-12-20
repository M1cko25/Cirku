import type { ProjectDocument } from '@cirku/project-format'

export type TemplateId = 'smart-room' | 'greenhouse' | 'parking-sensor' | 'plant-monitor'

/** What a template card in the New project dialog shows (Phase 7 UI v1, section F). */
export interface TemplateMeta {
  readonly id: TemplateId
  readonly name: string
  readonly description: string
  /** Boards the template uses, as short labels for the card. */
  readonly boards: readonly string[]
  /** Part ids shown as the card picture (thumbnail of the main board or sensor). */
  readonly pictureParts: readonly string[]
}

export interface TemplateBuildOptions {
  readonly id: string
  readonly now: string
}

export interface ProjectTemplate {
  readonly meta: TemplateMeta
  build(options: TemplateBuildOptions): ProjectDocument
}
