import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import {
  createCommandRunner,
  createMcpHandler,
  createProjectApi,
  createRateLimiter,
  displayClientName,
  listCommandSchemas,
  listMcpTools,
  MCP_VERSIONS,
  STATUS_TOOL,
  type AccessMode,
  type McpActivity,
} from './index'
import { stubHost } from './testing/stubHost'

function setup(initialAccess: AccessMode = 'read') {
  const api = createProjectApi(
    createEmptyProject({ id: 'p1', name: 'Blink', now: '2026-12-17T00:00:00.000Z' }),
  )
  const { host, compiled } = stubHost(() => api.project)
  const state = { access: initialAccess, time: 0 }
  const activity: McpActivity[] = []
  const handler = createMcpHandler({
    serverVersion: '9.9.9',
    access: () => state.access,
    now: () => state.time,
    onActivity: (a) => activity.push(a),
    invoke: (name, input, ctx) =>
      createCommandRunner({ api, host, access: ctx.access }).invoke(name, input, { author: 'ai' }),
  })
  return { api, handler, state, activity, compiled }
}

let nextId = 1
const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: nextId++, method, params })
const call = (name: string, args: unknown = {}) => rpc('tools/call', { name, arguments: args })
type Reply = { result?: Record<string, any>; error?: { code: number; message: string; data?: any } } // eslint-disable-line @typescript-eslint/no-explicit-any

describe('handshake', () => {
  it('echoes a supported version, names the server and the client', async () => {
    const { handler } = setup()
    const r = (await handler.handle(
      1,
      rpc('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'claude-code', version: '2.0' },
      }),
    )) as Reply
    expect(r.result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'cirku', version: '9.9.9' },
      capabilities: { tools: {} },
    })
    expect(handler.clientName(1)).toBe('Claude Code')
    expect(
      await handler.handle(1, { jsonrpc: '2.0', method: 'notifications/initialized' }),
    ).toBeNull()
  })

  it('offers the newest legacy version for an unknown one', async () => {
    const { handler } = setup()
    const r = (await handler.handle(
      1,
      rpc('initialize', { protocolVersion: '1999-01-01' }),
    )) as Reply
    expect(r.result!.protocolVersion).toBe('2025-11-25')
  })

  it('serves the stateless 2026 form and rejects unknown versions with -32022', async () => {
    const { handler } = setup()
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': { name: 'Claude Desktop', version: '1' },
    }
    const d = (await handler.handle(2, rpc('server/discover', { _meta: meta }))) as Reply
    expect(d.result).toMatchObject({ resultType: 'complete', supportedVersions: MCP_VERSIONS })
    const l = (await handler.handle(2, rpc('tools/list', { _meta: meta }))) as Reply
    expect(l.result!.resultType).toBe('complete')
    expect(handler.clientName(2)).toBe('Claude Desktop')
    const bad = (await handler.handle(
      2,
      rpc('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }),
    )) as Reply
    expect(bad.error).toMatchObject({ code: -32022, data: { requested: '1900-01-01' } })
  })

  it('answers ping, and errors for unknown methods and bad messages', async () => {
    const { handler } = setup()
    expect(((await handler.handle(1, rpc('ping'))) as Reply).result).toEqual({})
    expect(((await handler.handle(1, rpc('resources/list'))) as Reply).error!.code).toBe(-32601)
    expect(((await handler.handle(1, 'nope')) as Reply).error!.code).toBe(-32600)
  })

  it('names clients from their own title or a lower-case id', () => {
    expect(displayClientName({ name: 'claude-code' })).toBe('Claude Code')
    expect(displayClientName({ name: 'claude-ai' })).toBe('Claude Desktop')
    expect(displayClientName({ name: 'local-agent-mode-cirku' })).toBe('Claude Desktop')
    expect(displayClientName({ name: 'x', title: 'Cursor' })).toBe('Cursor')
    expect(displayClientName({ name: 'My App 1' })).toBe('My App 1')
    expect(displayClientName(undefined)).toBeNull()
  })
})

describe('tools/list', () => {
  it('matches the command registry exactly, with the exported JSON Schemas', async () => {
    const { handler } = setup()
    const r = (await handler.handle(1, rpc('tools/list'))) as Reply
    const tools = r.result!.tools as {
      name: string
      inputSchema: { type: string }
      description: string
    }[]
    const schemas = listCommandSchemas()
    expect(tools.map((t) => t.name)).toEqual([...schemas.map((s) => s.name), STATUS_TOOL])
    expect(tools.map((t) => t.name)).not.toContain('restore_part')
    for (const t of tools.filter((x) => x.name !== STATUS_TOOL)) {
      const s = schemas.find((x) => x.name === t.name)!
      expect(t.inputSchema.type).toBe('object')
      expect(t.inputSchema).toMatchObject(s.inputSchema)
      expect(t.description.startsWith(s.description)).toBe(true)
    }
    const annotations = listMcpTools().map((t) => [t.name, t.annotations.readOnlyHint])
    expect(annotations).toContainEqual(['get_project', true])
    expect(annotations).toContainEqual(['add_device', false])
  })
})

describe('tools/call', () => {
  it('refuses a changing command in read-only mode and logs it', async () => {
    const { handler, api, activity } = setup('read')
    handler.handle(
      1,
      rpc('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'claude-code' } }),
    )
    const r = (await handler.handle(1, call('add_device', { partId: 'uno', id: 'u1' }))) as Reply
    expect(r.result!.isError).toBe(true)
    expect(r.result!.content[0].text).toMatch(/read-only/)
    expect(api.project.parts).toHaveLength(0)
    expect(activity.at(-1)).toMatchObject({
      tool: 'add_device',
      status: 'refused',
      client: 'Claude Code',
    })
    const ok = (await handler.handle(1, call('get_project'))) as Reply
    expect(ok.result!.isError).toBe(false)
    expect(JSON.parse(ok.result!.content[0].text).undoable).toBe(false)
  })

  it('checks access at every call, so the dialog radio applies at once', async () => {
    const { handler, api, state } = setup('read')
    expect(
      (
        (await handler.handle(
          1,
          call('add_part', { id: 'a', partId: 'led_5mm', name: 'LED' }),
        )) as Reply
      ).result!.isError,
    ).toBe(true)
    state.access = 'read-write'
    const r = (await handler.handle(
      1,
      call('add_part', { id: 'a', partId: 'led_5mm', name: 'LED' }),
    )) as Reply
    expect(r.result!.isError).toBe(false)
    expect(api.project.parts).toHaveLength(1)
    expect(api.history).toHaveLength(1)
    expect(api.history[0]!.author).toBe('ai')
    const body = JSON.parse(r.result!.content[0].text)
    expect(body.undoable).toBe(true)
    expect(body.changes.parts.added).toEqual(['a'])
  })

  it('accepts aliases, reports unknown tools as protocol errors and bad input as tool errors', async () => {
    const { handler } = setup('read-write')
    const alias = (await handler.handle(
      1,
      call('write_firmware', { path: 'x.ino', content: 'a' }),
    )) as Reply
    expect(alias.result).toBeDefined()
    expect(((await handler.handle(1, call('nope'))) as Reply).error!.code).toBe(-32602)
    expect(((await handler.handle(1, call('restore_part'))) as Reply).error!.code).toBe(-32602)
    const bad = (await handler.handle(1, call('add_part', { id: 5 }))) as Reply
    expect(bad.result!.isError).toBe(true)
    expect(bad.result!.content[0].text).toMatch(/Invalid input/)
  })

  it('sends a screenshot as an image block, not as text', async () => {
    const { handler } = setup('read')
    const r = (await handler.handle(1, call('screenshot_view'))) as Reply
    expect(r.result!.content.map((c: { type: string }) => c.type)).toEqual(['text', 'image'])
    expect(r.result!.content[0].text).not.toContain('"base64":""')
  })

  it('rate-limits compile (6/min) and start (20/min) and tells the model when to retry', async () => {
    const { handler, state, activity, compiled } = setup('read-write')
    await handler.handle(1, call('add_device', { partId: 'uno', id: 'uno-1' }))
    for (let i = 0; i < 6; i++) {
      const r = (await handler.handle(1, call('compile', { boardId: 'uno-1' }))) as Reply
      expect(r.result!.isError).toBe(false)
      state.time += 1000
    }
    const limited = (await handler.handle(1, call('compile', { boardId: 'uno-1' }))) as Reply
    expect(limited.result!.isError).toBe(true)
    expect(limited.result!.content[0].text).toMatch(
      /Rate limit: compile is limited to 6 per 60 s.*Try again in 54 s/,
    )
    expect(compiled).toHaveLength(6)
    expect(activity.at(-1)!.status).toBe('rate-limited')
    state.time += 54_000
    expect(
      ((await handler.handle(1, call('compile', { boardId: 'uno-1' }))) as Reply).result!.isError,
    ).toBe(false)

    for (let i = 0; i < 20; i++) await handler.handle(1, call('start'))
    expect(((await handler.handle(1, call('start'))) as Reply).result!.content[0].text).toMatch(
      /start is limited to 20/,
    )
  })

  it('does not count refused or other calls against a limit', () => {
    let t = 0
    const limiter = createRateLimiter({ compile: { limit: 1, windowMs: 100 } }, () => t)
    expect(limiter.take('get_project')).toEqual({ ok: true })
    expect(limiter.take('compile')).toEqual({ ok: true })
    expect(limiter.take('compile')).toMatchObject({ ok: false, retryInMs: 100 })
    t = 100
    expect(limiter.take('compile')).toEqual({ ok: true })
  })
})
