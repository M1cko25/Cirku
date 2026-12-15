import { expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import { renameProject } from './index'

it('applies and undoes a rename', () => {
  const start = createEmptyProject('Old')
  const cmd = renameProject('New')
  const renamed = cmd.apply(start)
  expect(renamed.name).toBe('New')
  expect(cmd.undo(renamed).name).toBe('Old')
})
