import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { McpEvent, McpInfo, Platform } from '@cirku/ui'
import {
  createMcpHandler,
  type AccessMode,
  type JsonRpcResponse,
  type McpActivity,
  type McpHandler,
} from '@cirku/project-api'
import { createProjectHost } from '@/services/projectHost'
import type { McpTab } from '@/services/mcpConfig'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

export interface McpConnection {
  id: number
  /** From the client's own `initialize` or request metadata; null until it says. */
  client: string | null
}

const LOG_LIMIT = 8

/**
 * Local MCP server, app side (step 6.5, ADR-060). Claude Desktop / Claude Code start `cirku mcp`,
 * which relays to the native loopback server; every message arrives here as an event and is
 * answered by the MCP handler, which runs project-api commands on the open project with author
 * `ai`. Access defaults to read-only on every launch and is never saved.
 */
export const useMcpStore = defineStore('mcp', () => {
  const info = ref<McpInfo | null>(null)
  const access = ref<AccessMode>('read')
  const connections = ref<McpConnection[]>([])
  const log = ref<McpActivity[]>([])
  const dialogOpen = ref(false)
  const tab = ref<McpTab>('claude-code')

  let started = false
  let handler: McpHandler | null = null

  function upsert(conn: number, client?: string | null) {
    const existing = connections.value.find((c) => c.id === conn)
    if (!existing) {
      connections.value = [...connections.value, { id: conn, client: client ?? null }]
    } else if (client && existing.client !== client) {
      connections.value = connections.value.map((c) => (c.id === conn ? { ...c, client } : c))
    }
  }

  async function reply(platform: Platform, conn: number, body: JsonRpcResponse | null) {
    if (!body) return
    try {
      await platform.mcpRespond(conn, JSON.stringify(body))
    } catch {
      // The AI app went away before the answer; nothing to tell it.
    }
  }

  async function onEvent(platform: Platform, event: McpEvent) {
    if (event.kind === 'close') {
      handler?.closeConnection(event.conn)
      connections.value = connections.value.filter((c) => c.id !== event.conn)
      return
    }
    upsert(event.conn)
    if (event.kind !== 'message' || event.line === null || !handler) return
    let message: unknown
    try {
      message = JSON.parse(event.line)
    } catch {
      await reply(platform, event.conn, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      })
      return
    }
    await reply(platform, event.conn, await handler.handle(event.conn, message))
  }

  /** Attaches to the native server once, at app start. */
  async function start(platform: Platform) {
    if (started) return
    started = true
    const projectStore = useProjectStore()
    const sim = useSimulationStore()
    let serverVersion = '0.0.0'
    try {
      serverVersion = await platform.appVersion()
    } catch {
      // Keep the placeholder.
    }
    handler = createMcpHandler({
      serverVersion,
      access: () => access.value,
      onActivity: (a) => {
        log.value = [a, ...log.value].slice(0, LOG_LIMIT)
      },
      onClient: (conn, client) => upsert(conn, client),
      invoke: async (name, input, ctx) => {
        // The runner is built per call so the dialog's access radio applies at once, and it
        // works on whichever project is open in the window at that moment.
        const runner = projectStore.createRunner(
          createProjectHost(platform),
          ctx.access,
          () => sim.isEditingLocked,
        )
        const result = await runner.invoke(name, input, { author: 'ai' })
        if (result.undoable) projectStore.aiEditedBy = ctx.client
        return result
      },
    })
    try {
      await platform.onMcpEvent((e) => void onEvent(platform, e))
      info.value = await platform.mcpAttach()
    } catch {
      info.value = null
    }
  }

  function setAccess(value: AccessMode) {
    access.value = value
  }

  async function disconnectAll(platform: Platform) {
    for (const c of connections.value) await platform.mcpDisconnect(c.id).catch(() => {})
  }

  return {
    info,
    access,
    connections,
    log,
    dialogOpen,
    tab,
    start,
    setAccess,
    disconnectAll,
    openDialog: (which?: McpTab) => {
      if (which) tab.value = which
      dialogOpen.value = true
    },
    closeDialog: () => (dialogOpen.value = false),
    /** Test hook: feed an event as the native side would. */
    handleEvent: onEvent,
  }
})
