/** Copy-ready setup text for the Connect an AI app dialog (ADR-060). Pure; the path is the real exe. */

export type McpTab = 'claude-desktop' | 'claude-code' | 'other'

export const MCP_SERVER_NAME = 'cirku'

/** The `claude_desktop_config.json` block. JSON.stringify escapes the Windows backslashes. */
export function claudeDesktopConfig(exePath: string): string {
  return JSON.stringify(
    { mcpServers: { [MCP_SERVER_NAME]: { command: exePath, args: ['mcp'] } } },
    null,
    2,
  )
}

/** One line for a terminal; the path is quoted so it survives spaces in both cmd and PowerShell. */
export function claudeCodeCommand(exePath: string): string {
  return `claude mcp add ${MCP_SERVER_NAME} -- "${exePath}" mcp`
}

/** For any other MCP app that can launch a stdio server. */
export function otherAppConfig(exePath: string): string {
  return [`Transport: stdio`, `Command: ${exePath}`, `Arguments: mcp`].join('\n')
}

/** "just now", "2 s ago", "3 min ago" for the activity log. */
export function formatAgo(thenMs: number, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - thenMs) / 1000))
  if (s < 2) return 'just now'
  if (s < 60) return `${s} s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ago`
  return `${Math.floor(m / 60)} h ago`
}
