import { CommandError } from './command'
import { listCommandSchemas, type CommandJsonSchema } from './jsonSchema'
import { commandAliases } from './outputs'
import type { AccessMode, InvokeResult } from './runner'

/**
 * The MCP server's protocol side (step 6.5, ADR-060). Pure: no sockets, no Vue. The Rust bridge
 * (`cirku mcp`) only moves lines; every message ends up in `handle()`.
 *
 * Both protocol generations are served: the 2025-11-25 and older `initialize` handshake, and the
 * stateless 2026-07-28 form (`server/discover`, version and client info in every request's `_meta`).
 * Keep `MCP_VERSIONS` in sync with `SUPPORTED_VERSIONS` in `src-tauri/mcp-link/src/lib.rs`.
 */
export const MCP_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const LEGACY_VERSIONS = MCP_VERSIONS.slice(1)
const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
const META_CLIENT = 'io.modelcontextprotocol/clientInfo'
const META_SERVER = 'io.modelcontextprotocol/serverInfo'

/** Per tool: at most `limit` calls in `windowMs`. Compile and run are the costly ones. */
export interface RateLimit {
  limit: number
  windowMs: number
}
export const DEFAULT_RATE_LIMITS: Record<string, RateLimit> = {
  compile: { limit: 6, windowMs: 60_000 },
  run_test_suite: { limit: 6, windowMs: 60_000 },
  start: { limit: 20, windowMs: 60_000 },
  step: { limit: 20, windowMs: 60_000 },
  screenshot_view: { limit: 20, windowMs: 60_000 },
}

export function createRateLimiter(limits: Record<string, RateLimit>, now: () => number) {
  const calls = new Map<string, number[]>()
  return {
    /** Counts a call. `retryInMs` is set when the call must wait. */
    take(tool: string): { ok: true } | { ok: false; retryInMs: number; limit: RateLimit } {
      const limit = limits[tool]
      if (!limit) return { ok: true }
      const t = now()
      const recent = (calls.get(tool) ?? []).filter((x) => t - x < limit.windowMs)
      if (recent.length >= limit.limit) {
        calls.set(tool, recent)
        return { ok: false, retryInMs: recent[0]! + limit.windowMs - t, limit }
      }
      recent.push(t)
      calls.set(tool, recent)
      return { ok: true }
    },
  }
}

export type McpActivityStatus = 'ok' | 'error' | 'refused' | 'rate-limited'
export interface McpActivity {
  /** `now()` when the call finished. */
  time: number
  client: string
  tool: string
  status: McpActivityStatus
  message?: string
}

export interface McpHandlerOptions {
  /** Runs a command in the open project (author `ai`). Throws CommandError on a bad call. */
  invoke(
    name: string,
    input: unknown,
    context: { access: AccessMode; client: string },
  ): Promise<InvokeResult>
  /** Read-only or read-write, read at every call (the dialog's radio). */
  access(): AccessMode
  serverVersion: string
  now?: () => number
  rateLimits?: Record<string, RateLimit>
  onActivity?(activity: McpActivity): void
  /** A client told us its name (initialize, or `_meta` of a stateless request). */
  onClient?(conn: number, client: string): void
}

type Id = string | number | null
export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: Id
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export interface McpTool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean }
}

const MAX_TEXT = 200_000

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Names Claude Desktop reports for itself: its chat, and its agent mode. */
const CLAUDE_DESKTOP = /^(claude-ai$|local-agent-mode)/

/** "claude-code" → "Claude Code", "claude-ai" → "Claude Desktop"; a client's own title wins. */
export function displayClientName(info: unknown): string | null {
  if (!isRecord(info)) return null
  const title = typeof info.title === 'string' ? info.title.trim() : ''
  const name = typeof info.name === 'string' ? info.name.trim() : ''
  if (title) return title
  if (!name) return null
  if (CLAUDE_DESKTOP.test(name)) return 'Claude Desktop'
  if (/^[a-z0-9._-]+$/.test(name)) {
    return name
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join(' ')
  }
  return name
}

function toTool(c: CommandJsonSchema): McpTool {
  const schema = { ...c.inputSchema }
  if (schema.type === undefined) schema.type = 'object'
  return {
    name: c.name,
    title: c.name.replace(/_/g, ' '),
    description: c.readOnly ? c.description : `${c.description} (Changes the project.)`,
    inputSchema: schema,
    annotations: { readOnlyHint: c.readOnly, destructiveHint: false, openWorldHint: false },
  }
}

/**
 * Always in the list, also while Cirku is closed: the bridge (`cirku mcp`) serves this same list
 * from `src-tauri/mcp-link/tools.json` when the app is not running, because some AI apps (Claude
 * Desktop) read the tool list once at start-up and never ask again.
 */
export const STATUS_TOOL = 'cirku_status'
const statusTool: McpTool = {
  name: STATUS_TOOL,
  title: 'Cirku status',
  description:
    'Checks that the Cirku app is open and connected, and whether this connection may change the project. Changes nothing.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}

/** The MCP tool list: every public project-api command, in registry order, then `cirku_status`. */
export function listMcpTools(): McpTool[] {
  return [...listCommandSchemas().map(toTool), statusTool]
}

export function createMcpHandler(options: McpHandlerOptions) {
  const now = options.now ?? (() => Date.now())
  const limiter = createRateLimiter(options.rateLimits ?? DEFAULT_RATE_LIMITS, now)
  const tools = listMcpTools()
  const byName = new Map(tools.map((t) => [t.name, t]))
  const readOnly = new Map(listCommandSchemas().map((c) => [c.name, c.readOnly]))
  const clients = new Map<number, string>()

  const serverInfo = { name: 'cirku', title: 'Cirku', version: options.serverVersion }

  function reply(id: Id, result: Record<string, unknown>, modern: boolean): JsonRpcResponse {
    const body = modern
      ? { ...result, resultType: 'complete', _meta: { [META_SERVER]: serverInfo } }
      : result
    return { jsonrpc: '2.0', id, result: body }
  }
  function fail(id: Id, code: number, message: string, data?: unknown): JsonRpcResponse {
    return {
      jsonrpc: '2.0',
      id,
      error: data === undefined ? { code, message } : { code, message, data },
    }
  }

  function learnClient(conn: number, info: unknown) {
    const name = displayClientName(info)
    if (name && clients.get(conn) !== name) {
      clients.set(conn, name)
      options.onClient?.(conn, name)
    }
  }

  function activity(conn: number, tool: string, status: McpActivityStatus, message?: string) {
    options.onActivity?.({
      time: now(),
      client: clients.get(conn) ?? 'AI app',
      tool,
      status,
      message,
    })
  }

  function toolError(text: string): Record<string, unknown> {
    return { content: [{ type: 'text', text }], isError: true }
  }

  function toContent(result: InvokeResult): Record<string, unknown> {
    const content: Record<string, unknown>[] = []
    let output: unknown = result.output
    if (
      isRecord(output) &&
      typeof output.base64 === 'string' &&
      typeof output.mimeType === 'string'
    ) {
      content.push({ type: 'image', data: output.base64, mimeType: output.mimeType })
      output = { ...output, base64: '(image sent separately)' }
    }
    const body: Record<string, unknown> = { output, undoable: result.undoable }
    if (result.changes) body.changes = result.changes
    if (result.warnings) body.warnings = result.warnings
    let text = JSON.stringify(body)
    if (text.length > MAX_TEXT) {
      text = `${text.slice(0, MAX_TEXT)}… (cut: ${text.length - MAX_TEXT} more characters. Ask for less, e.g. a smaller limit.)`
    }
    content.unshift({ type: 'text', text })
    return { content, isError: false }
  }

  async function callTool(
    conn: number,
    id: Id,
    params: Record<string, unknown>,
    modern: boolean,
  ): Promise<JsonRpcResponse> {
    const requested = typeof params.name === 'string' ? params.name : ''
    const name = commandAliases[requested] ?? requested
    if (name === STATUS_TOOL) {
      const text =
        options.access() === 'read-write'
          ? 'Cirku is open and connected. Access: read and write, so you can build and change the project open in the Cirku window.'
          : 'Cirku is open and connected. Access: read only. To build or change the project, ask the user to choose "Read and write" in Cirku (Settings → AI → Connect an AI app).'
      activity(conn, name, 'ok')
      return reply(id, { content: [{ type: 'text', text }], isError: false }, modern)
    }
    if (!byName.has(name)) return fail(id, -32602, `Unknown tool: ${requested || '(no name)'}`)
    const access = options.access()
    const client = clients.get(conn) ?? 'AI app'

    if (access === 'read' && readOnly.get(name) === false) {
      const text = `${name} changes the project, and this connection is read-only. Ask the user to choose "Read and write" in Cirku (Settings → AI → Connect an AI app).`
      activity(conn, name, 'refused', text)
      return reply(id, toolError(text), modern)
    }
    const slot = limiter.take(name)
    if (!slot.ok) {
      const seconds = Math.max(1, Math.ceil(slot.retryInMs / 1000))
      const text = `Rate limit: ${name} is limited to ${slot.limit.limit} per ${slot.limit.windowMs / 1000} s for AI apps. Try again in ${seconds} s.`
      activity(conn, name, 'rate-limited', text)
      return reply(id, toolError(text), modern)
    }
    try {
      const result = await options.invoke(name, params.arguments ?? {}, { access, client })
      activity(conn, name, 'ok')
      return reply(id, toContent(result), modern)
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e)
      activity(conn, name, 'error', text)
      // A bad call is the model's to fix: report it as a tool error, not a protocol error.
      return reply(id, toolError(e instanceof CommandError ? text : `Failed: ${text}`), modern)
    }
  }

  return {
    clientName: (conn: number) => clients.get(conn) ?? null,
    closeConnection: (conn: number) => void clients.delete(conn),
    tools,

    /** One JSON-RPC message in; the response out, or null for a notification. */
    async handle(conn: number, message: unknown): Promise<JsonRpcResponse | null> {
      if (!isRecord(message) || typeof message.method !== 'string') {
        return fail(null, -32600, 'Invalid request')
      }
      const id: Id =
        typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null
      const isRequest = message.id !== undefined
      const params = isRecord(message.params) ? message.params : {}
      const meta = isRecord(params._meta) ? params._meta : {}
      const askedVersion = typeof meta[META_VERSION] === 'string' ? meta[META_VERSION] : null
      const modern = askedVersion !== null

      if (!isRequest) return null // notifications/initialized, notifications/cancelled, ...

      if (askedVersion !== null && !MCP_VERSIONS.includes(askedVersion)) {
        return fail(id, -32022, 'Unsupported protocol version', {
          supported: MCP_VERSIONS,
          requested: askedVersion,
        })
      }
      if (modern) learnClient(conn, meta[META_CLIENT])

      switch (message.method) {
        case 'initialize': {
          learnClient(conn, params.clientInfo)
          const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
          return reply(
            id,
            {
              protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0],
              capabilities: { tools: { listChanged: false } },
              serverInfo,
              instructions:
                'Cirku is a 3D IoT simulator. Tools act on the project open in the Cirku window. Read get_building_guide once before placing or wiring parts (breadboard coordinates, rail numbering, wire ends, checks). Start with get_project or get_scene_graph, build with batch or add_device and connect_pins, then check_circuit, compile and start. Writes need "Read and write" in Cirku\'s Connect an AI app dialog.',
            },
            false,
          )
        }
        case 'server/discover':
          return reply(
            id,
            {
              supportedVersions: MCP_VERSIONS,
              capabilities: { tools: {} },
              instructions:
                'Cirku is a 3D IoT simulator. Tools act on the project open in the Cirku window. Read get_building_guide once before placing or wiring parts.',
            },
            true,
          )
        case 'ping':
          return reply(id, {}, modern)
        case 'tools/list':
          return reply(id, { tools }, modern)
        case 'tools/call':
          return callTool(conn, id, params, modern)
        default:
          return fail(id, -32601, `Method not found: ${message.method}`)
      }
    },
  }
}

export type McpHandler = ReturnType<typeof createMcpHandler>
