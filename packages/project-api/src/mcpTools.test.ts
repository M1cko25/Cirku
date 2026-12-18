import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createMcpHandler, listMcpTools, STATUS_TOOL } from './mcp'
import type { AccessMode } from './runner'

/**
 * The bridge (`cirku mcp`) serves this file as its tool list while the Cirku app is closed, so an
 * AI app that lists tools once at start-up (Claude Desktop) still gets every tool.
 * Regenerate after changing commands: CIRKU_WRITE_MCP_TOOLS=1 npx vitest run packages/project-api/src/mcpTools.test.ts
 */
const file = fileURLToPath(
  new URL('../../../apps/desktop/src-tauri/mcp-link/tools.json', import.meta.url),
)

describe('mcp-link tools.json', () => {
  it('matches the app tool list', () => {
    const expected = `${JSON.stringify(listMcpTools(), null, 2)}\n`
    if (process.env.CIRKU_WRITE_MCP_TOOLS === '1') writeFileSync(file, expected)
    expect(readFileSync(file, 'utf8')).toBe(expected)
  })

  it('always offers cirku_status', () => {
    expect(listMcpTools().some((t) => t.name === STATUS_TOOL)).toBe(true)
  })
})

describe('cirku_status in the app', () => {
  it('says Cirku is connected and which access the connection has', async () => {
    let access: AccessMode = 'read'
    const handler = createMcpHandler({
      invoke: () => Promise.reject(new Error('not called')),
      access: () => access,
      serverVersion: 'test',
    })
    const call = async () =>
      (await handler.handle(1, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: STATUS_TOOL, arguments: {} },
      })) as { result: { isError: boolean; content: { text: string }[] } }
    const ro = await call()
    expect(ro.result.isError).toBe(false)
    expect(ro.result.content[0]!.text).toContain('read only')
    access = 'read-write'
    expect((await call()).result.content[0]!.text).toContain('read and write')
  })
})
