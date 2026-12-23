import { describe, expect, it } from 'vitest'
import {
  createEmptyProject,
  FACING_DOWN,
  parseProject,
  projectSchema,
  serializeProject,
} from '@cirku/project-format'
import { CommandError, createProjectApi } from './index'

/** A tank with a pump, an HC-SR04 and a float switch in it, a pot, a tap, a valve and three hoses. */
function garden() {
  const api = createProjectApi(createEmptyProject({ id: 'p', now: '2026-12-23T00:00:00.000Z' }))
  api.run('add_water_item', { kind: 'tank', position: [0, 0, 0] })
  api.run('add_water_item', { kind: 'pot', position: [0.5, 0, 0] })
  api.run('add_water_item', { kind: 'tap', position: [-0.5, 0.3, 0] })
  for (const [id, partId] of [
    ['pump', 'pump_mini'],
    ['sonar', 'ultrasonic_hcsr04'],
    ['float', 'float_switch'],
    ['valve', 'water_valve_12v'],
    ['uno', 'uno'],
  ]) {
    api.run('add_part', {
      id,
      partId,
      name: id,
      transform: { position: [1, 0, 1], rotation: [0, 0, 0, 1], scale: 1 },
    })
  }
  api.run('place_in_water', { partId: 'pump', itemId: 'tank-1', offset: [0.05, 0] })
  api.run('place_in_water', { partId: 'sonar', itemId: 'tank-1' })
  api.run('place_in_water', { partId: 'float', itemId: 'tank-1', offset: [-0.05, 0] })
  const part = (id: string) => ({ kind: 'part', id })
  const item = (id: string) => ({ kind: 'item', id })
  api.run('add_hose', { from: part('pump'), to: item('pot-1') })
  api.run('add_hose', { from: item('tap-1'), to: part('valve') })
  api.run('add_hose', { from: part('valve'), to: item('tank-1') })
  return api
}
type Api = ReturnType<typeof garden>
const at = (api: Api, id: string) => api.project.parts.find((p) => p.id === id)!.transform

describe('water commands', () => {
  it('round-trip through undo, redo and a saved file', () => {
    const steps: [string, unknown][] = [
      ['add_water_item', { kind: 'tank', shape: 'round', litres: 1, ntu: 200 }],
      ['update_water_item', { id: 'tank-1', position: [0, 0.4, 0.2], heightM: 0.3, name: 'Big' }],
      ['update_water_item', { id: 'pot-1', soilMoisturePct: 10, drying: 'fast' }],
      ['remove_water_item', { id: 'tank-1' }],
      [
        'add_hose',
        { from: { kind: 'item', id: 'tank-1' }, to: { kind: 'floor', position: [0, 0, 1] } },
      ],
      ['remove_hose', { id: 'hose-1' }],
      ['set_rain', { rain: 'heavy', rainHourSec: 30 }],
      ['place_in_water', { partId: 'pump', itemId: 'tank-1' }],
      ['restore_water', { water: null }],
      ['remove_part', { id: 'pump' }],
    ]
    for (const [name, input] of steps) {
      const api = garden()
      const before = api.project
      api.run(name, input)
      const after = api.project
      expect(after, name).not.toEqual(before)
      expect(projectSchema.safeParse(after).success, name).toBe(true)
      const parsed = parseProject(serializeProject(after))
      expect(parsed.ok && parsed.project.environment.water, name).toEqual(after.environment.water)
      api.undo()
      expect(api.project, name).toEqual(before)
      api.redo()
      expect(api.project, name).toEqual(after)
    }
  })

  it('puts parts where they belong', () => {
    const api = garden()
    expect(at(api, 'pump').position).toEqual([0.05, 0, 0])
    expect(at(api, 'sonar').position[1]).toBeCloseTo(0.18, 6)
    expect(at(api, 'sonar').rotation).toEqual(FACING_DOWN)
    expect(at(api, 'float').position[1]).toBeCloseTo(0.12, 6)
    expect(() => api.run('place_in_water', { partId: 'uno', itemId: 'tank-1' })).toThrow(
      /does not go in/,
    )
    expect(() =>
      api.run('place_in_water', { partId: 'pump', itemId: 'tank-1', offset: [1, 0] }),
    ).toThrow(/outside/)
  })

  it('a moved or resized tank takes its parts along, and nothing else', () => {
    const api = garden()
    const uno = at(api, 'uno')
    api.run('update_water_item', { id: 'tank-1', position: [0.1, 0.5, 0], heightM: 0.25 })
    expect(at(api, 'pump').position[0]).toBeCloseTo(0.15, 6)
    expect(at(api, 'pump').position[1]).toBeCloseTo(0.5, 6)
    expect(at(api, 'sonar').position[1]).toBeCloseTo(0.5 + 0.25 + 0.03, 6)
    expect(at(api, 'float').position[1]).toBeCloseTo(0.5 + 0.2, 6)
    expect(at(api, 'uno')).toEqual(uno)
  })

  it('a removed part or tank takes its hoses with it', () => {
    const api = garden()
    api.run('remove_part', { id: 'valve' })
    expect(api.project.environment.water!.hoses!.map((h) => h.id)).toEqual(['hose-1'])
    api.run('remove_water_item', { id: 'pot-1' })
    expect(api.project.environment.water!.hoses).toEqual([])
  })

  it('keeps the water inside the tank and explains bad calls', () => {
    const api = garden()
    api.run('update_water_item', { id: 'tank-1', litres: 50 })
    expect(api.project.environment.water!.items![0]).toMatchObject({ kind: 'tank' })
    expect((api.project.environment.water!.items![0] as { litres: number }).litres).toBeCloseTo(3.6)
    expect(() => api.run('update_water_item', { id: 'nope', name: 'x' })).toThrow(CommandError)
    expect(() => api.run('remove_hose', { id: 'nope' })).toThrow(CommandError)
    expect(() =>
      api.run('add_hose', { from: { kind: 'part', id: 'uno' }, to: { kind: 'item', id: 'pot-1' } }),
    ).toThrow(/no hose connection/)
  })
})
