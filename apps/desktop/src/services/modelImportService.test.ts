import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import type { ModelImportResult } from '@cirku/scene'
import { buildWorldSimulationFromProject } from './worldService'
import {
  buildSceneModelFromImport,
  computeWorldObstaclesForModels,
  deriveModelNameFromFile,
  serializeModelSidecarJson,
} from './modelImportService'

const sampleImportResult: ModelImportResult = {
  fileName: 'smart_room.obj',
  format: 'obj',
  unitScale: 'cm',
  needsUnitsPrompt: true,
  glbBytes: new Uint8Array([1, 2, 3]),
  glbBase64: 'AQID',
  sizeM: [3, 2.4, 2.5],
  rawSize: [300, 240, 250],
  triangleCount: 1800,
  meshNames: ['Floor', 'Wall_North'],
  colliders: [{ id: 'col-1', min: [-1.5, 0, -1.25], max: [1.5, 2.4, -1.15], kind: 'room' }],
  warnings: [{ code: 'missing_units', message: 'OBJ has no units' }],
  suggestedRole: 'room',
  compressed: true,
}

describe('modelImportService (3.7)', () => {
  it('locks room models by default, deduplicates names, and serializes sidecar JSON', () => {
    const room = buildSceneModelFromImport({
      result: sampleImportResult,
      existingModels: [],
      id: 'm1',
    })
    expect(room.name).toBe('smart room')
    expect(room.locked).toBe(true)
    expect(room.role).toBe('room')

    expect(deriveModelNameFromFile('smart_room.obj', [room])).toBe('smart room 2')

    const obstacle = buildSceneModelFromImport({
      result: { ...sampleImportResult, suggestedRole: 'obstacle' },
      existingModels: [room],
      id: 'm2',
    })
    expect(obstacle.locked).toBe(false)

    const sidecar = JSON.parse(serializeModelSidecarJson(room)) as {
      schemaVersion: number
      role: string
      setup: { colliders: unknown[] }
    }
    expect(sidecar.schemaVersion).toBe(1)
    expect(sidecar.role).toBe('room')
    expect(sidecar.setup.colliders).toHaveLength(1)
  })

  it('feeds room/obstacle model colliders into WorldSimulation so HC-SR04 raycasts hit walls', () => {
    const project = createEmptyProject({ id: 'p-room', now: '2026-12-16T00:00:00.000Z' })
    const wall = buildSceneModelFromImport({
      result: {
        ...sampleImportResult,
        colliders: [{ id: 'wall', min: [-1, 0, 0.9], max: [1, 2, 1.1], kind: 'obstacle' }],
      },
      existingModels: [],
      id: 'm-wall',
      role: 'obstacle',
    })
    project.scene.models = [wall]

    const obstacles = computeWorldObstaclesForModels(project.scene.models)
    expect(obstacles).toHaveLength(1)
    expect(obstacles[0]?.min[2]).toBeCloseTo(0.9, 3)

    const world = buildWorldSimulationFromProject(project)
    const hit = world.raycast([0, 0.5, 0], [0, 0, 1], 4, 0n)
    expect(hit).not.toBeNull()
    expect(hit?.distanceM).toBeCloseTo(0.9, 2)
  })
})
