import { expect, it } from 'vitest'
import { PROJECT_FORMAT_VERSION, createEmptyProject } from './index'

it('creates an empty project that survives a JSON round trip', () => {
  const project = createEmptyProject('Blink')
  expect(project.formatVersion).toBe(PROJECT_FORMAT_VERSION)
  expect(JSON.parse(JSON.stringify(project))).toEqual(project)
})
