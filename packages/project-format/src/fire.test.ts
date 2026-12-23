import { describe, expect, it } from 'vitest'
import {
  createEmptyProject,
  createFireItem,
  fireBoxes,
  fireItemSchema,
  flameHeightM,
  firePowerKw,
  parseProject,
  serializeProject,
  spreadReachM,
  type FireKind,
  type SceneModel,
} from './index'

const model = (id: string, patch: Partial<SceneModel> = {}): SceneModel =>
  ({
    id,
    name: id,
    role: 'obstacle',
    transform: { position: [1, 0, 0], rotation: [0, 0, 0, 1], scale: 2 },
    sizeM: [0.4, 0.5, 0.2],
    visible: true,
    locked: false,
    burn: { material: 'wood', burnSec: 60 },
    ...patch,
  }) as SceneModel

describe('fire in a project', () => {
  it('old projects have none and stay as they are', () => {
    const project = createEmptyProject({ id: 'p', now: '2026-12-23T00:00:00.000Z' })
    const parsed = parseProject(serializeProject(project))
    expect(parsed.ok && 'fire' in parsed.project.environment).toBe(false)
    expect(fireBoxes(project)).toEqual([])
  })

  it('every kind of new item is valid and gets its own name', () => {
    for (const kind of ['candle', 'fire', 'smoke', 'box'] as FireKind[]) {
      const first = createFireItem({ id: 'a', kind, existing: [] })
      const second = createFireItem({ id: 'b', kind, existing: [first] })
      expect(fireItemSchema.safeParse(first).success).toBe(true)
      expect(second.name).not.toBe(first.name)
    }
  })

  it('bigger fires are hotter, taller and reach further', () => {
    const kw = [0.05, 0.2, 0.5, 1].map((w) => firePowerKw('fire', w))
    const tall = [0.05, 0.2, 0.5, 1].map((w, i) => flameHeightM('fire', kw[i]!, w))
    const reach = kw.map(spreadReachM)
    for (const list of [kw, tall, reach]) {
      expect(list).toEqual([...list].sort((a, b) => a - b))
    }
    expect(spreadReachM(firePowerKw('candle', 0.03))).toBeLessThan(0.1)
  })

  it('fire spreads to boxes and to models that can burn, never to a room or a hidden one', () => {
    const project = createEmptyProject({ id: 'p', now: '2026-12-23T00:00:00.000Z' })
    project.environment.fire = {
      items: [
        createFireItem({ id: 'fire', kind: 'fire', existing: [] }),
        createFireItem({ id: 'box', kind: 'box', existing: [], position: [0, 0.1, 0] }),
        { ...createFireItem({ id: 'plain', kind: 'box', existing: [] }), canBurn: false },
      ],
    }
    project.scene.models = [
      model('shelf'),
      model('room', { role: 'room' }),
      model('hidden', { visible: false }),
      model('metal', { burn: undefined }),
    ]
    const boxes = fireBoxes(project)
    expect(boxes.map((b) => [b.id, b.burn !== null, b.solid])).toEqual([
      ['box', true, true],
      ['plain', false, true],
      ['shelf', true, false],
    ])
    expect(boxes[0]!.min[1]).toBeCloseTo(0.1)
    expect(boxes[0]!.max[1]).toBeCloseTo(0.4)
    expect(boxes[2]!.max[0] - boxes[2]!.min[0]).toBeCloseTo(0.8)
    expect(boxes[2]!.max[1]).toBeCloseTo(1)
  })
})
