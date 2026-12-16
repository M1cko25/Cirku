import { describe, expect, it } from 'vitest'
import { createEmptyProject, parseProject, serializeProject } from '@cirku/project-format'
import { createProjectApi } from './api'

function makeApi() {
  return createProjectApi(createEmptyProject({ id: 'proj-world', now: '2026-12-16T00:00:00.000Z' }))
}

describe('project-api world commands (3.5, 3.6)', () => {
  it('updates global environment & day/night settings with undo/redo and .cirku round-trip', () => {
    const api = makeApi()
    expect(api.project.environment.dayNight).toBeUndefined()

    api.run('update_environment', {
      temperatureC: 27.5,
      humidityPct: 64,
      lightLux: 820,
      soilMoisturePct: 55,
      dayNight: {
        enabled: true,
        startHour: 6.5,
        dayLengthPreset: '1m',
        dayLengthSimSeconds: 60,
      },
    })

    expect(api.project.environment.temperatureC).toBe(27.5)
    expect(api.project.environment.soilMoisturePct).toBe(55)
    expect(api.project.environment.dayNight).toEqual({
      enabled: true,
      startHour: 6.5,
      dayLengthPreset: '1m',
      dayLengthSimSeconds: 60,
    })

    // Persists cleanly in .cirku JSON
    const parsed = parseProject(serializeProject(api.project))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.project.environment.dayNight?.dayLengthSimSeconds).toBe(60)
      expect(parsed.project.environment.soilMoisturePct).toBe(55)
    }

    expect(api.undo()).toBe(true)
    expect(api.project.environment.temperatureC).toBe(25)
    expect(api.project.environment.dayNight).toBeUndefined()
    expect(api.project.environment.soilMoisturePct).toBeUndefined()

    expect(api.redo()).toBe(true)
    expect(api.project.environment.temperatureC).toBe(27.5)
    expect(api.project.environment.dayNight?.enabled).toBe(true)
  })

  it('supports zone CRUD (add, update, resize, remove) with exact undo/redo', () => {
    const api = makeApi()

    api.run('add_zone', {
      id: 'zone-room',
      name: 'Room',
      shape: { kind: 'box', min: [-1.5, 0, -1.5], max: [1.5, 2.4, 1.5] },
      fields: { temperatureC: 23, humidityPct: 48, lightLux: 350, soilMoisturePct: 40 },
      enabled: true,
    })

    expect(api.project.environment.zones).toHaveLength(1)
    expect(api.project.environment.zones?.[0]?.name).toBe('Room')

    // Reject duplicate id
    expect(() =>
      api.run('add_zone', {
        id: 'zone-room',
        name: 'Duplicate',
        shape: { kind: 'box', min: [0, 0, 0], max: [1, 1, 1] },
        fields: { temperatureC: 20 },
      }),
    ).toThrow(/already exists/)

    // Update zone values & resize box
    api.run('update_zone', {
      id: 'zone-room',
      name: 'Kitchen',
      shape: { kind: 'box', min: [-2, 0, -1.5], max: [2, 2.6, 1.5] },
      fields: { temperatureC: 29.5 },
    })

    expect(api.project.environment.zones?.[0]?.name).toBe('Kitchen')
    expect(api.project.environment.zones?.[0]?.fields.temperatureC).toBe(29.5)
    expect(api.project.environment.zones?.[0]?.fields.humidityPct).toBe(48)

    // Remove zone
    api.run('remove_zone', { id: 'zone-room' })
    expect(api.project.environment.zones).toHaveLength(0)

    // Undo remove -> Kitchen restored
    expect(api.undo()).toBe(true)
    expect(api.project.environment.zones?.[0]?.name).toBe('Kitchen')
    expect(api.project.environment.zones?.[0]?.fields.temperatureC).toBe(29.5)

    // Undo update -> Room restored
    expect(api.undo()).toBe(true)
    expect(api.project.environment.zones?.[0]?.name).toBe('Room')
    expect(api.project.environment.zones?.[0]?.fields.temperatureC).toBe(23)

    // Undo add -> empty
    expect(api.undo()).toBe(true)
    expect(api.project.environment.zones).toHaveLength(0)

    // Redo all three
    expect(api.redo()).toBe(true)
    expect(api.redo()).toBe(true)
    expect(api.project.environment.zones?.[0]?.name).toBe('Kitchen')
  })

  it('supports walking-person CRUD and path editing with exact undo/redo', () => {
    const api = makeApi()

    api.run('add_person', {
      id: 'person-1',
      name: 'Person 1',
      waypoints: [
        [-1.2, 0, 0.8],
        [1.2, 0, 0.8],
      ],
      speedPreset: 'walk',
      speedMps: 1.2,
      loopMode: 'ping-pong',
      paused: false,
      visible: true,
    })

    expect(api.project.environment.people).toHaveLength(1)

    // Edit waypoints, speed, loopMode, and pause
    api.run('update_person', {
      id: 'person-1',
      waypoints: [
        [-1.2, 0, 0.8],
        [0, 0, 1.5],
        [1.2, 0, 0.8],
      ],
      speedPreset: 'run',
      speedMps: 2.6,
      loopMode: 'loop',
      paused: true,
    })

    const updated = api.project.environment.people?.[0]
    expect(updated?.waypoints).toHaveLength(3)
    expect(updated?.speedPreset).toBe('run')
    expect(updated?.speedMps).toBe(2.6)
    expect(updated?.loopMode).toBe('loop')
    expect(updated?.paused).toBe(true)

    // Undo path edit
    expect(api.undo()).toBe(true)
    const reverted = api.project.environment.people?.[0]
    expect(reverted?.waypoints).toHaveLength(2)
    expect(reverted?.speedPreset).toBe('walk')
    expect(reverted?.paused).toBe(false)

    // Remove and undo
    api.run('remove_person', { id: 'person-1' })
    expect(api.project.environment.people).toHaveLength(0)
    expect(api.undo()).toBe(true)
    expect(api.project.environment.people).toHaveLength(1)
  })
})
