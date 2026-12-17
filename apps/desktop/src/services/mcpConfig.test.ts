import { describe, expect, it } from 'vitest'
import { claudeCodeCommand, claudeDesktopConfig, formatAgo, otherAppConfig } from './mcpConfig'

const EXE = String.raw`C:\Program Files\Cirku\cirku.exe`

describe('MCP setup text', () => {
  it('builds Claude Desktop JSON with the real path, escaped, and the mcp argument', () => {
    const json = JSON.parse(claudeDesktopConfig(EXE))
    expect(json).toEqual({ mcpServers: { cirku: { command: EXE, args: ['mcp'] } } })
    expect(claudeDesktopConfig(EXE)).toContain(String.raw`C:\\Program Files\\Cirku\\cirku.exe`)
  })

  it('builds the one-line Claude Code command with the path quoted', () => {
    expect(claudeCodeCommand(EXE)).toBe(
      String.raw`claude mcp add cirku -- "C:\Program Files\Cirku\cirku.exe" mcp`,
    )
  })

  it('lists command and argument for other apps', () => {
    expect(otherAppConfig('/usr/bin/cirku')).toBe(
      'Transport: stdio\nCommand: /usr/bin/cirku\nArguments: mcp',
    )
  })

  it('formats ages for the log', () => {
    expect(formatAgo(1000, 1500)).toBe('just now')
    expect(formatAgo(0, 2000)).toBe('2 s ago')
    expect(formatAgo(0, 180_000)).toBe('3 min ago')
  })
})
