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

  it('adds a car with defaults, changes its look and keeps name and path', () => {
    const api = makeApi()
    api.run('add_moving_object', { kind: 'car' })
    const car = api.project.environment.people![0]!
    expect(car).toMatchObject({ id: 'car-1', name: 'Car 1', kind: 'car', speedMps: 0.5 })

    api.run('update_moving_object', { id: 'car-1', sizeM: 0.3, warm: false })
    api.run('update_moving_object', { id: 'car-1', kind: 'ball' })
    const ball = api.project.environment.people![0]!
    expect(ball).toMatchObject({ name: 'Car 1', kind: 'ball', speedMps: 1.5 })
    expect(ball.waypoints).toEqual(car.waypoints)
    expect(ball).not.toHaveProperty('sizeM')
    expect(ball).not.toHaveProperty('warm')

    api.undo()
    expect(api.project.environment.people![0]).toEqual({ ...car, sizeM: 0.3, warm: false })
    api.undo()
    expect(api.project.environment.people![0]).toEqual(car)
  })

  it('takes the imported file along when an own 3D file is removed, and undo brings back both', () => {
    const api = makeApi()
    const model = {
      id: 'm1',
      name: 'Forklift',
      sourceFileName: 'forklift.stl',
      sourceFormat: 'stl',
      unitScale: 'mm',
      glbBase64: 'Z2xURg==',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      orientationDeg: [0, 0, 0],
      locked: false,
      visible: true,
      role: 'obstacle',
      sizeM: [1, 2, 3],
      triangleCount: 12,
    }
    expect(() => api.run('add_moving_object', { kind: 'model', modelId: 'm1' })).toThrow(/m1/)
    api.run('batch', {
      steps: [
        { name: 'add_model', input: model },
        { name: 'add_moving_object', input: { id: 'f1', kind: 'model', modelId: 'm1' } },
      ],
    })
    const added = api.project
    api.undo()
    expect(api.project.environment.people).toEqual([])
    expect(api.project.scene.models).toEqual([])
    api.redo()

    api.run('remove_moving_object', { id: 'f1' })
    expect(api.project.scene.models).toEqual([])
    api.undo()
    expect(api.project.scene.models).toEqual(added.scene.models)
    expect(api.project.environment.people).toEqual(added.environment.people)
  })
})
