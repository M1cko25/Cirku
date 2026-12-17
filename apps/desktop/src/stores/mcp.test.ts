import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, type McpEvent, type Platform } from '@cirku/ui'
import { useMcpStore } from './mcp'
import { useProjectStore } from './project'

function setup() {
  const sent: { conn: number; body: Record<string, any> }[] = [] // eslint-disable-line @typescript-eslint/no-explicit-any
  const platform: Platform = {
    ...createMockPlatform(),
    mcpRespond: vi.fn(
      async (conn: number, line: string) => void sent.push({ conn, body: JSON.parse(line) }),
    ),
  }
  const store = useMcpStore()
  const project = useProjectStore()
  const message = (conn: number, body: unknown): McpEvent => ({
    kind: 'message',
    conn,
    line: JSON.stringify(body),
  })
  const rpc = (id: number, method: string, params?: unknown) => ({
    jsonrpc: '2.0',
    id,
    method,
    params,
  })
  const send = async (conn: number, id: number, method: string, params?: unknown) => {
    await store.handleEvent(platform, message(conn, rpc(id, method, params)))
    return sent.at(-1)!.body
  }
  return { store, project, platform, sent, send }
}

describe('MCP store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('starts read-only, names the client, and refuses writes until the radio changes', async () => {
    const { store, project, platform, send } = setup()
    await store.start(platform)
    expect(store.access).toBe('read')

    await store.handleEvent(platform, { kind: 'open', conn: 4, line: null })
    expect(store.connections).toEqual([{ id: 4, client: null }])
    await send(4, 1, 'initialize', {
      protocolVersion: '2025-11-25',
      clientInfo: { name: 'claude-code', version: '2' },
    })
    expect(store.connections).toEqual([{ id: 4, client: 'Claude Code' }])

    const refused = await send(4, 2, 'tools/call', {
      name: 'add_part',
      arguments: { id: 'led-1', partId: 'led_5mm', name: 'LED' },
    })
    expect(refused.result.isError).toBe(true)
    expect(project.project.parts).toHaveLength(0)
    expect(store.log[0]).toMatchObject({
      tool: 'add_part',
      status: 'refused',
      client: 'Claude Code',
    })

    store.setAccess('read-write')
    const ok = await send(4, 3, 'tools/call', {
      name: 'add_part',
      arguments: { id: 'led-1', partId: 'led_5mm', name: 'LED' },
    })
    expect(ok.result.isError).toBe(false)
    expect(project.project.parts.map((p) => p.id)).toEqual(['led-1'])
    // one undo step, and the next cloud version is labelled with the client
    expect(project.canUndo).toBe(true)
    expect(project.aiEditedSinceSync).toBe(true)
    expect(project.aiEditedBy).toBe('Claude Code')
    project.undo()
    expect(project.project.parts).toHaveLength(0)
  })

  it('works on the project that is open at the time of each call', async () => {
    const { store, project, platform, send } = setup()
    await store.start(platform)
    store.setAccess('read-write')
    project.reset('First')
    expect(
      (await send(1, 1, 'tools/call', { name: 'get_project' })).result.content[0].text,
    ).toContain('First')
    project.reset('Second')
    expect(
      (await send(1, 2, 'tools/call', { name: 'get_project' })).result.content[0].text,
    ).toContain('Second')
  })

  it('answers bad JSON with a parse error and forgets closed connections', async () => {
    const { store, platform, sent } = setup()
    await store.start(platform)
    await store.handleEvent(platform, { kind: 'message', conn: 2, line: '{oops' })
    expect(sent[0]!.body.error.code).toBe(-32700)
    await store.handleEvent(platform, { kind: 'close', conn: 2, line: null })
    expect(store.connections).toEqual([])
  })

  it('keeps only the last 8 tool calls in the log', async () => {
    const { store, platform, send } = setup()
    await store.start(platform)
    for (let i = 0; i < 10; i++) await send(1, i, 'tools/call', { name: 'get_project' })
    expect(store.log).toHaveLength(8)
  })
})
