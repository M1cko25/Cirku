import { beforeEach, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectStore } from './project'

beforeEach(() => setActivePinia(createPinia()))

it('starts with an empty project', () => {
  const store = useProjectStore()
  expect(store.project.name).toBe('Untitled')
  expect(store.project.devices).toEqual([])
})
