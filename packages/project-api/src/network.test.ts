import { describe, expect, it } from 'vitest'
import { createEmptyProject, parseProject, serializeProject } from '@cirku/project-format'
import { createCommandRunner, createProjectApi, listCommandSchemas } from './index'
import { stubHost } from './testing/stubHost'

const settings = {
  enabled: true,
  defaultRoute: 'mock' as const,
  hosts: [
    { host: 'localhost:3000', route: 'real' as const, allowed: true },
    { host: 'broker.hivemq.com', route: 'real' as const },
  ],
  secretNames: ['PLANT_API_KEY'],
}

function makeApi() {
  return createProjectApi(createEmptyProject({ id: 'p-net', now: '2026-12-20T00:00:00.000Z' }))
}

describe('set_real_network (Phase 8, 8.1)', () => {
  it('saves the bridge settings in the project with undo and a .cirku round trip', () => {
    const api = makeApi()
    expect(api.project.realNetwork).toBeUndefined()
    api.run('set_real_network', settings)
    expect(api.project.realNetwork).toEqual(settings)
    const reopened = parseProject(serializeProject(api.project))
    expect(reopened.ok && reopened.project.realNetwork).toEqual(settings)
    api.undo()
    expect(api.project.realNetwork).toBeUndefined()
    api.redo()
    api.run('set_real_network', null)
    expect(api.project.realNetwork).toBeUndefined()
  })

  it('rejects secret names that are not UPPER_SNAKE', () => {
    const api = makeApi()
    expect(() => api.run('set_real_network', { ...settings, secretNames: ['api-key'] })).toThrow()
  })

  it('cannot be called by the assistant or an MCP client, not even in a batch', async () => {
    const api = makeApi()
    const { host } = stubHost(() => api.project)
    const runner = createCommandRunner({ api, host })
    await expect(runner.invoke('set_real_network', settings, { author: 'ai' })).rejects.toThrow(
      'Unknown command',
    )
    await expect(
      runner.invoke('batch', { steps: [{ name: 'set_real_network', input: settings }] }),
    ).rejects.toThrow()
    expect(api.project.realNetwork).toBeUndefined()
    expect(listCommandSchemas().some((c) => c.name === 'set_real_network')).toBe(false)
  })
})
