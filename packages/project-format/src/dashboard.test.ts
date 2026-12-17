import { describe, expect, it } from 'vitest'
import { createEmptyProject, parseProject, projectSchema, serializeProject } from './index'

const NOW = '2026-12-17T00:00:00.000Z'

describe('project dashboard (5.6)', () => {
  it('keeps createEmptyProject valid without a dashboard', () => {
    const p = createEmptyProject({ id: 'p1', now: NOW })
    expect(p.dashboard).toBeUndefined()
    expect(projectSchema.safeParse(p).success).toBe(true)
  })

  it('round-trips widgets through save/open', () => {
    const p = createEmptyProject({ id: 'p1', now: NOW })
    p.dashboard = {
      widgets: [
        {
          id: 'w1',
          type: 'gauge',
          x: 0,
          y: 0,
          w: 3,
          h: 3,
          title: 'Temperature',
          topic: 'home/temp',
          field: 'data.raw',
          unit: '°C',
          min: 0,
          max: 50,
        },
        {
          id: 'w2',
          type: 'line_chart',
          x: 3,
          y: 0,
          w: 6,
          h: 4,
          title: 'History',
          topic: 'home/temp',
          windowSec: 60,
        },
        {
          id: 'w3',
          type: 'switch',
          x: 9,
          y: 0,
          w: 3,
          h: 2,
          title: 'Lamp',
          topic: 'home/lamp/state',
          publishTopic: 'home/lamp/set',
          onPayload: 'ON',
          offPayload: 'OFF',
        },
        { id: 'w4', type: 'value_tile', x: 0, y: 4, w: 2, h: 2, title: '', topic: '' },
      ],
    }
    expect(parseProject(serializeProject(p))).toEqual({ ok: true, project: p })
  })

  it('rejects widgets outside the grid or with an unknown type', () => {
    const base = createEmptyProject({ id: 'p1', now: NOW })
    const widget = { id: 'w1', type: 'gauge', x: 12, y: 0, w: 2, h: 2, title: '', topic: '' }
    expect(projectSchema.safeParse({ ...base, dashboard: { widgets: [widget] } }).success).toBe(
      false,
    )
    expect(
      projectSchema.safeParse({
        ...base,
        dashboard: { widgets: [{ ...widget, x: 0, type: 'pie' }] },
      }).success,
    ).toBe(false)
  })
})
