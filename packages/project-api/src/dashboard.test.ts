import { describe, expect, it } from 'vitest'
import { createEmptyProject, parseProject, serializeProject } from '@cirku/project-format'
import { CommandError } from './command'
import { createProjectApi } from './api'

function makeApi() {
  return createProjectApi(createEmptyProject({ id: 'proj-dash', now: '2026-12-17T00:00:00.000Z' }))
}

describe('project-api dashboard commands (5.6)', () => {
  it('adds, updates, moves and removes widgets with undo/redo', () => {
    const api = makeApi()
    const empty = api.project
    api.run('add_dashboard_widget', { id: 'g1', type: 'gauge', x: 0, y: 0, w: 3, h: 3 })
    expect(api.project.dashboard?.widgets).toEqual([
      { id: 'g1', type: 'gauge', x: 0, y: 0, w: 3, h: 3, title: '', topic: '' },
    ])

    api.run('update_dashboard_widget', {
      id: 'g1',
      title: 'Temp',
      topic: ' home/temp ',
      field: 'data.raw',
      unit: '°C',
      min: 0,
      max: 40,
    })
    let w = api.project.dashboard!.widgets[0]!
    expect(w).toMatchObject({ title: 'Temp', topic: 'home/temp', field: 'data.raw', max: 40 })

    // Clearing optional settings with null / empty string.
    api.run('update_dashboard_widget', { id: 'g1', field: '', max: null })
    w = api.project.dashboard!.widgets[0]!
    expect(w.field).toBeUndefined()
    expect(w.max).toBeUndefined()
    api.undo()
    expect(api.project.dashboard!.widgets[0]!.field).toBe('data.raw')

    api.run('move_dashboard_widget', { id: 'g1', x: 6, y: 2, w: 6, h: 4 })
    expect(api.project.dashboard!.widgets[0]).toMatchObject({ x: 6, y: 2, w: 6, h: 4 })
    api.undo()
    expect(api.project.dashboard!.widgets[0]).toMatchObject({ x: 0, y: 0, w: 3, h: 3 })
    api.redo()

    api.run('add_dashboard_widget', { id: 's1', type: 'switch', x: 0, y: 4, w: 2, h: 2 })
    const beforeRemove = api.project
    api.run('remove_dashboard_widget', { id: 'g1' })
    expect(api.project.dashboard!.widgets.map((x) => x.id)).toEqual(['s1'])
    api.undo()
    // Undo puts the widget back in its old place in the list.
    expect(api.project).toEqual(beforeRemove)

    // Undo everything: the dashboard disappears again.
    while (api.undo()) {
      /* drain */
    }
    expect(api.project).toEqual(empty)
    expect(api.project.dashboard).toBeUndefined()
  })

  it('rejects widgets that leave the grid, duplicate ids and unknown widgets', () => {
    const api = makeApi()
    expect(() =>
      api.run('add_dashboard_widget', { id: 'g1', type: 'gauge', x: 10, y: 0, w: 3, h: 3 }),
    ).toThrow(CommandError)
    api.run('add_dashboard_widget', { id: 'g1', type: 'gauge', x: 9, y: 0, w: 3, h: 3 })
    expect(() =>
      api.run('add_dashboard_widget', { id: 'g1', type: 'gauge', x: 0, y: 0, w: 3, h: 3 }),
    ).toThrow(/already exists/)
    expect(() => api.run('move_dashboard_widget', { id: 'g1', w: 4 })).toThrow(CommandError)
    expect(() => api.run('remove_dashboard_widget', { id: 'nope' })).toThrow(/No dashboard/)
  })

  it('survives a .cirku round trip', () => {
    const api = makeApi()
    api.run('add_dashboard_widget', {
      id: 'c1',
      type: 'line_chart',
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      title: 'Temp history',
      topic: 'home/temp',
      windowSec: 30,
    })
    expect(parseProject(serializeProject(api.project))).toEqual({ ok: true, project: api.project })
  })
})
