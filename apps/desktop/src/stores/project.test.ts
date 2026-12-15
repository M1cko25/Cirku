import { beforeEach, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectStore } from './project'

beforeEach(() => setActivePinia(createPinia()))

it('starts with an empty project', () => {
  const store = useProjectStore()
  expect(store.project.name).toBe('Untitled')
  expect(store.project.parts).toEqual([])
  expect(store.canUndo).toBe(false)
})

it('runs commands and undoes/redoes them reactively', () => {
  const store = useProjectStore()
  store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  expect(store.project.parts).toHaveLength(1)
  expect(store.canUndo).toBe(true)
  store.undo()
  expect(store.project.parts).toHaveLength(0)
  expect(store.canRedo).toBe(true)
  store.redo()
  expect(store.project.parts[0]?.name).toBe('Uno')
})
