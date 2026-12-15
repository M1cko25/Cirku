import type { ProjectDocument } from '@cirku/project-format'

/** A command changes a project and knows how to undo itself. Grows in step 1.5. */
export interface ProjectCommand {
  readonly type: string
  apply(project: ProjectDocument): ProjectDocument
  undo(project: ProjectDocument): ProjectDocument
}

export function renameProject(name: string): ProjectCommand {
  let previous = ''
  return {
    type: 'project.rename',
    apply(project) {
      previous = project.name
      return { ...project, name }
    },
    undo(project) {
      return { ...project, name: previous }
    },
  }
}
