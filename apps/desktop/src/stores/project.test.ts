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
  expect(store.isDirty).toBe(false)
  store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  expect(store.project.parts).toHaveLength(1)
  expect(store.canUndo).toBe(true)
  expect(store.isDirty).toBe(true)
  store.undo()
  expect(store.project.parts).toHaveLength(0)
  expect(store.canRedo).toBe(true)
  expect(store.isDirty).toBe(false)
  store.redo()
  expect(store.project.parts[0]?.name).toBe('Uno')
  expect(store.isDirty).toBe(true)
})

it('updates scene camera without affecting undo or dirty state', () => {
  const store = useProjectStore()
  store.setCamera({ preset: 'top', position: [0, 0.5, 0.001], target: [0, 0, 0] })
  expect(store.project.scene.camera.preset).toBe('top')
  expect(store.canUndo).toBe(false)
  expect(store.isDirty).toBe(false)
})
