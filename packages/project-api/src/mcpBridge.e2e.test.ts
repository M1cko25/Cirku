/// <reference types="node" />
/**
 * Headless end-to-end for step 6.5: a fake MCP client talks to the REAL `cirku-mcp` bridge binary
 * over stdio; the bridge talks to a stub app (a loopback server with the same token rule as the
 * Rust one) that runs the real MCP handler and command runner on a stub host.
 * Skipped unless the bridge is built: `cargo build -p cirku-mcp-link` in apps/desktop/src-tauri.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createEmptyProject } from '@cirku/project-format'
import { createCommandRunner, createMcpHandler, createProjectApi } from './index'
import { stubHost } from './testing/stubHost'

const exe = process.platform === 'win32' ? 'cirku-mcp.exe' : 'cirku-mcp'
const targetDir =
  process.env.CARGO_TARGET_DIR ??
  resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../apps/desktop/src-tauri/target')
const bridgePath = process.env.CIRKU_MCP_BRIDGE ?? join(targetDir, 'debug', exe)
const built = existsSync(bridgePath)

const BLINK =
  'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }\n'
const TOKEN = 'e2e-session-token'

/* eslint-disable @typescript-eslint/no-explicit-any -- test replies are untyped JSON */
interface Rpc {
  id?: number
  result?: any
  error?: any
}

class FakeClient {
  private waiting = new Map<number, (m: Rpc) => void>()
  private nextId = 1
  constructor(private child: ChildProcessWithoutNullStreams) {
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      const m = JSON.parse(line) as Rpc
      if (m.id !== undefined) this.waiting.get(m.id)?.(m)
    })
  }
  request(method: string, params?: unknown): Promise<Rpc> {
    const id = this.nextId++
    return new Promise((resolveReply, reject) => {
      const timer = setTimeout(() => reject(new Error(`no reply to ${method}`)), 10_000)
      this.waiting.set(id, (m) => {
        clearTimeout(timer)
        resolveReply(m)
      })
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  }
  notify(method: string) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`)
  }
  async tool(name: string, args: unknown = {}) {
    const r = await this.request('tools/call', { name, arguments: args })
    expect(r.error).toBeUndefined()
    const text = r.result.content[0].text as string
    return {
      isError: r.result.isError as boolean,
      text,
      json: r.result.isError ? null : JSON.parse(text),
    }
  }
  close() {
    this.child.stdin.end()
  }
}

describe.skipIf(!built)('MCP bridge end to end (real cirku-mcp binary, stub app)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cirku-mcp-e2e-'))
  const api = createProjectApi(
    createEmptyProject({ id: 'p1', name: 'Blink', now: '2026-12-17T00:00:00.000Z' }),
  )
  const { host } = stubHost(() => api.project)
  let access: 'read' | 'read-write' = 'read'
  const handler = createMcpHandler({
    serverVersion: '0.0.0',
    access: () => access,
    invoke: (name, input, ctx) =>
      createCommandRunner({ api, host, access: ctx.access }).invoke(name, input, { author: 'ai' }),
  })
  let server: net.Server
  let wrongTokens = 0

  beforeAll(async () => {
    server = net.createServer((socket) => {
      const conn = 1
      const rl = readline.createInterface({ input: socket })
      rl.on('error', () => {})
      let authed = false
      rl.on('line', (line) => {
        if (!authed) {
          if (JSON.parse(line).token !== TOKEN) {
            wrongTokens++
            socket.end('{"ok":false,"error":"Not authorised"}\n')
            return
          }
          authed = true
          socket.write('{"ok":true,"app":"cirku"}\n')
          return
        }
        void handler
          .handle(conn, JSON.parse(line))
          .then((reply) => reply && socket.write(`${JSON.stringify(reply)}\n`))
      })
      socket.on('error', () => {})
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  })
  afterAll(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const launch = () =>
    new FakeClient(spawn(bridgePath, [], { env: { ...process.env, CIRKU_MCP_DIR: dir } }))
  const writeSession = (token: string) =>
    writeFileSync(
      join(dir, 'session.json'),
      JSON.stringify({ port: (server.address() as net.AddressInfo).port, token, pid: 1 }),
    )

  it('says "Open Cirku first" until the app is up, then builds a blink project', async () => {
    rmSync(join(dir, 'session.json'), { force: true })
    const client = launch()
    const init = await client.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'claude-code', version: '1' },
    })
    expect(init.result.serverInfo.name).toBe('cirku')
    client.notify('notifications/initialized')
    const down = await client.tool('get_project')
    expect(down.isError).toBe(true)
    expect(down.text).toMatch(/Open the Cirku app/)

    writeSession('wrong-token')
    expect((await client.tool('get_project')).text).toMatch(/Open the Cirku app/)
    expect(wrongTokens).toBeGreaterThan(0)
    expect(api.project.parts).toHaveLength(0)

    writeSession(TOKEN)
    const list = await client.request('tools/list')
    expect(list.result.tools.length).toBeGreaterThan(30)
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain('add_device')

    // Default read-only: inspecting works, building is refused.
    expect((await client.tool('get_project')).isError).toBe(false)
    const refused = await client.tool('add_device', { partId: 'uno', id: 'uno-1' })
    expect(refused.isError).toBe(true)
    expect(refused.text).toMatch(/read-only/)

    access = 'read-write'
    await client.tool('add_device', { partId: 'uno', id: 'uno-1', name: 'Uno' })
    await client.tool('add_part', { id: 'r-1', partId: 'resistor', name: 'R1' })
    await client.tool('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED' })
    await client.tool('connect_pins', {
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'r-1', pinId: '1' },
    })
    await client.tool('connect_pins', {
      from: { partInstanceId: 'r-1', pinId: '2' },
      to: { partInstanceId: 'led-1', pinId: 'anode' },
    })
    await client.tool('connect_pins', {
      from: { partInstanceId: 'led-1', pinId: 'cathode' },
      to: { partInstanceId: 'uno-1', pinId: 'GND_1' },
    })
    await client.tool('write_file', { path: 'uno-1/sketch.ino', content: BLINK })
    expect((await client.tool('compile', { boardId: 'uno-1' })).json.output.ok).toBe(true)
    await client.tool('start')
    const pins = (await client.tool('read_pins')).json.output.pins
    expect(pins['uno-1'].D13.tone).toBe('high')
    expect((await client.tool('read_serial', { boardId: 'uno-1' })).text).toContain('blink')

    expect(api.project.parts.map((p) => p.id)).toEqual(['uno-1', 'r-1', 'led-1'])
    expect(api.project.wires).toHaveLength(3)
    expect(api.history.length).toBeGreaterThan(0)
    expect(api.history.every((h) => h.author === 'ai')).toBe(true)
    client.close()
  })
})
