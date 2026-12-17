import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Platform } from '@cirku/ui'
import { createProjectHost } from './projectHost'
import { useProjectStore } from '@/stores/project'

describe('createProjectHost', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('builds a project through the runner on the real stores and undoes it as one step', async () => {
    const store = useProjectStore()
    const host = createProjectHost({} as Platform)
    const runner = store.createRunner(host)
    const first = await runner.invoke(
      'add_device',
      { partId: 'uno', id: 'uno-1' },
      { author: 'ai' },
    )
    expect(first.changes?.parts.added).toEqual(['uno-1'])
    await runner.invoke(
      'add_part',
      { id: 'led-1', partId: 'led_5mm', name: 'LED' },
      { author: 'ai' },
    )
    const sheet = await runner.invoke('get_part_datasheet', { partId: 'uno' })
    expect((sheet.output as { pins: unknown[] }).pins.length).toBeGreaterThan(10)
    expect(host.status().status).toBe('idle')
    expect(store.project.parts).toHaveLength(2)
    store.undo()
    store.undo()
    expect(store.project.parts).toHaveLength(0)
    expect(store.project.files).toHaveLength(0)
  })

  it('refuses changes while locked', async () => {
    const store = useProjectStore()
    const runner = store.createRunner(createProjectHost({} as Platform), 'read-write', () => true)
    await expect(runner.invoke('add_part', { id: 'a', partId: 'uno', name: 'U' })).rejects.toThrow(
      /Stop the simulation/,
    )
  })
})
