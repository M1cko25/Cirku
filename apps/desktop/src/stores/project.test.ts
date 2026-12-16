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

it('a read-only shared project only accepts World panel changes', () => {
  const store = useProjectStore()
  store.setReadOnly(true)
  store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  expect(store.project.parts).toEqual([])
  store.setFileContent('uno-1/main.ino', 'void loop() {}')
  expect(store.project.files).toEqual([])
  store.run('update_environment', { temperatureC: 31 })
  expect(store.project.environment.temperatureC).toBe(31)
  store.setReadOnly(false)
  store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  expect(store.project.parts).toHaveLength(1)
})

it('counts edits, not camera moves, saves or no-op code edits', () => {
  const store = useProjectStore()
  store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  store.setCamera({ preset: 'top', position: [0, 0.5, 0.001], target: [0, 0, 0] })
  store.markSaved()
  expect(store.editCount).toBe(1)
  store.undo()
  store.redo()
  expect(store.editCount).toBe(3)
  store.setFileContent('sketch.ino', 'void setup() {}')
  store.setFileContent('sketch.ino', 'void setup() {}')
  expect(store.editCount).toBe(4)
  expect(store.undo()).toBe(true)
  store.undo()
  expect(store.undo()).toBe(false) // nothing left: not an edit
  expect(store.editCount).toBe(5)
})
