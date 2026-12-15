import { z } from 'zod'
import { defineCommand } from '../command'

export const renameProject = defineCommand({
  name: 'rename_project',
  description: 'Rename the open project.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ name: z.string().min(1).max(200) }),
  execute(project, { name }) {
    return {
      project: { ...project, name },
      output: { name },
      inverse: { name: 'rename_project', input: { name: project.name } },
    }
  },
})
