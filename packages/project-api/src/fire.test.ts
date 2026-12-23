import { describe, expect, it } from 'vitest'
import {
  createEmptyProject,
  MAX_BURN_BOXES,
  MAX_BURNING,
  parseProject,
  projectSchema,
  serializeProject,
} from '@cirku/project-format'
import { CommandError, createProjectApi } from './index'

function room() {
  const api = createProjectApi(createEmptyProject({ id: 'p', now: '2026-12-23T00:00:00.000Z' }))
  api.run('add_fire_item', { kind: 'fire', position: [0, 0, 0] })
  api.run('add_fire_item', { kind: 'box', position: [0.5, 0, 0] })
  return api
}
const items = (api: ReturnType<typeof room>) => api.project.environment.fire?.items ?? []

describe('fire commands', () => {
  it('round-trip through undo, redo and a saved file', () => {
    const steps: [string, unknown][] = [
      ['add_fire_item', { kind: 'candle' }],
      ['add_fire_item', { kind: 'smoke', smoke: 1, start: 'delay', delaySec: 5 }],
      ['update_fire_item', { id: 'fire-1', sizeM: 0.5, growSec: 30, start: 'hand', name: 'Bin' }],
      ['update_fire_item', { id: 'box-1', burn: { material: 'paper', burnSec: 20 } }],
      ['update_fire_item', { id: 'box-1', canBurn: false, boxM: [1, 1, 0.2] }],
      ['remove_fire_item', { id: 'fire-1' }],
      ['set_smoke_room', { roomM: [3, 5, 2.4], clearing: 'fast' }],
      ['restore_fire', { fire: null }],
    ]
    for (const [name, input] of steps) {
      const api = room()
      const before = api.project
      api.run(name, input)
      const after = api.project
      expect(after, name).not.toEqual(before)
      expect(projectSchema.safeParse(after).success, name).toBe(true)
      const parsed = parseProject(serializeProject(after))
      expect(parsed.ok && parsed.project.environment.fire, name).toEqual(after.environment.fire)
      api.undo()
      expect(api.project, name).toEqual(before)
      api.redo()
      expect(api.project, name).toEqual(after)
    }
  })

  it('undoing the first fire leaves a project without fire settings', () => {
    const api = createProjectApi(createEmptyProject({ id: 'p', now: '2026-12-23T00:00:00.000Z' }))
    api.run('add_fire_item', { kind: 'fire' })
    api.undo()
    expect('fire' in api.project.environment).toBe(false)
  })

  it('new fires do not land on top of each other', () => {
    const api = room()
    for (let i = 0; i < 4; i++) api.run('add_fire_item', { kind: 'fire' })
    const places = items(api).map((i) => i.position.join())
    expect(new Set(places).size).toBe(places.length)
  })

  it('stops at the limits and names what is missing', () => {
    const api = room()
    for (let i = 1; i < MAX_BURNING; i++) api.run('add_fire_item', { kind: 'candle' })
    expect(() => api.run('add_fire_item', { kind: 'smoke' })).toThrow(CommandError)
    for (let i = 1; i < MAX_BURN_BOXES; i++) api.run('add_fire_item', { kind: 'box' })
    expect(() => api.run('add_fire_item', { kind: 'box' })).toThrow(/30 burnable boxes/)
    expect(() => api.run('update_fire_item', { id: 'nope', smoke: 1 })).toThrow(/"nope"/)
  })
})
