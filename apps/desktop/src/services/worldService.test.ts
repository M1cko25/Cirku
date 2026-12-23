import { describe, expect, it } from 'vitest'
import { createEmptyProject, createMovingObject, IDENTITY_TRANSFORM } from '@cirku/project-format'
import {
  appendSparklineSample,
  buildSparklineSvgPoints,
  buildWorldSimulationFromProject,
  createDefaultZonePayload,
  evaluateSensorInspectorTelemetry,
  formatHourOfDay,
  isDaylightHour,
  syncWorldSimulationFromProject,
} from './worldService'

describe('worldService (3.5, 3.6)', () => {
  it('formats 24h hours and daylight boundaries cleanly', () => {
    expect(formatHourOfDay(0)).toBe('00:00')
    expect(formatHourOfDay(6.5)).toBe('06:30')
    expect(formatHourOfDay(18.75)).toBe('18:45')
    expect(isDaylightHour(5.5)).toBe(false)
    expect(isDaylightHour(12)).toBe(true)
    expect(isDaylightHour(20)).toBe(false)
  })

  it('hydrates WorldSimulation from project and syncs live edits while running', () => {
    const project = createEmptyProject({ id: 'p1', now: '2026-12-16T00:00:00.000Z' })
    const room = createDefaultZonePayload([], 'zone-room')
    const person = createMovingObject({ id: 'person-1', kind: 'person', existing: [] })
    project.environment.zones = [room]
    project.environment.people = [person]

    const world = buildWorldSimulationFromProject(project)
    expect(world.sampleEnvironment([0, 0.5, 0], 0n).temperatureC).toBe(23)
    expect(world.sampleEnvironment([0, 0.5, 0], 0n).zoneId).toBe('zone-room')
    expect(world.listPeople()).toHaveLength(1)

    // Edit zone temperature and enable day/night live while running
    project.environment.zones = [
      {
        ...room,
        fields: { ...room.fields, temperatureC: 31.5 },
      },
    ]
    project.environment.dayNight = {
      enabled: true,
      startHour: 0,
      dayLengthPreset: '1m',
      dayLengthSimSeconds: 60,
    }
    project.environment.people = [{ ...person, paused: true }]

    syncWorldSimulationFromProject(world, project, 2_000_000_000n)
    expect(world.sampleEnvironment([0, 0.5, 0], 2_000_000_000n).temperatureC).toBe(31.5)
    expect(world.dayNight?.enabled).toBe(true)
    expect(world.getPerson('person-1')?.paused).toBe(true)
  })

  it('uses an own 3D file as a moving body, not as standing scenery', () => {
    const project = createEmptyProject({ id: 'p3', now: '2026-12-16T00:00:00.000Z' })
    const model = {
      id: 'm1',
      name: 'Robot',
      sourceFileName: 'robot.glb',
      sourceFormat: 'glb' as const,
      unitScale: 'm' as const,
      glbBase64: 'x',
      transform: { ...IDENTITY_TRANSFORM },
      orientationDeg: [0, 0, 0] as [number, number, number],
      locked: false,
      visible: true,
      role: 'obstacle' as const,
      sizeM: [1, 1, 2] as [number, number, number],
      triangleCount: 12,
    }
    project.scene.models = [model]
    expect(buildWorldSimulationFromProject(project).listObstacles()).toHaveLength(1)

    project.environment.people = [
      {
        ...createMovingObject({ id: 'r1', kind: 'model', existing: [], model }),
        waypoints: [
          [0, 0, 5],
          [0, 0, 3],
        ],
        sizeM: 4,
      },
    ]
    const world = buildWorldSimulationFromProject(project)
    expect(world.listObstacles()).toHaveLength(0)
    // Twice the size of the file: 4 m long, so its front is 2 m ahead of its middle.
    expect(world.raycast([0, 0.1, 0], [0, 0, 1], 4, 0n)?.distanceM).toBeCloseTo(3, 6)
  })

  it('evaluates live sensor readings and Environment here block for inspector', () => {
    const project = createEmptyProject({ id: 'p2', now: '2026-12-16T00:00:00.000Z' })
    project.environment.zones = [
      {
        id: 'zone-kitchen',
        name: 'Kitchen',
        shape: { kind: 'box', min: [-1, 0, -1], max: [1, 2, 1] },
        fields: { temperatureC: 24.6, humidityPct: 51, lightLux: 420, soilMoisturePct: 35 },
        enabled: true,
      },
    ]
    const world = buildWorldSimulationFromProject(project)
    const dhtPart = {
      id: 'part-dht',
      partId: 'dht22',
      name: 'DHT22 1',
      transform: { ...IDENTITY_TRANSFORM, position: [0, 0.5, 0] as [number, number, number] },
      properties: {},
      pinLabels: {},
    }

    const telemetry = evaluateSensorInspectorTelemetry(dhtPart, world, project, 0n)
    expect(telemetry).not.toBeNull()
    expect(telemetry?.environmentHere.zoneName).toBe('Kitchen')
    expect(telemetry?.tiles).toEqual([
      { label: 'Temperature', value: '24.6', unit: '°C' },
      { label: 'Humidity', value: '51', unit: '%' },
    ])
  })

  it('maintains a 60-second sparkline window and builds valid SVG polyline points', () => {
    let history = appendSparklineSample([], {
      timeSec: 0,
      temperatureC: 20,
      humidityPct: 50,
      lightLux: 400,
      soilMoisturePct: 40,
    })
    history = appendSparklineSample(history, {
      timeSec: 30,
      temperatureC: 25,
      humidityPct: 55,
      lightLux: 500,
      soilMoisturePct: 45,
    })
    history = appendSparklineSample(history, {
      timeSec: 70,
      temperatureC: 30,
      humidityPct: 60,
      lightLux: 600,
      soilMoisturePct: 50,
    })

    // Sample at t=0 is pruned because cutoff is 70 - 60 = 10
    expect(history).toHaveLength(2)
    expect(history[0]?.timeSec).toBe(30)

    const points = buildSparklineSvgPoints([20, 25, 30], 80, 20, 20, 30)
    expect(points).toBe('0,18 40,10 80,2')
  })
})
