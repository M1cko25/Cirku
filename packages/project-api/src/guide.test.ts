import { describe, expect, it } from 'vitest'
import { BUILDING_GUIDE } from './commands/guide'
import { listMcpTools } from './mcp'
import { registry } from './registry'

describe('get_building_guide', () => {
  it('serves the circuit-building skill without its front matter', () => {
    expect(BUILDING_GUIDE.startsWith('# Cirku Circuit Builder')).toBe(true)
    expect(BUILDING_GUIDE).toContain('column(n) = n + 2 + floor((n - 1) / 5)')
  })

  it('explains how to seat ICs on a breadboard', () => {
    expect(BUILDING_GUIDE).toContain('### ICs on a breadboard')
    expect(BUILDING_GUIDE).toContain('Straddle the centre gap')
    expect(BUILDING_GUIDE).toContain('Tie every unused input')
  })

  it('is a read-only tool every MCP client gets', () => {
    expect(registry.get('get_building_guide')?.readOnly).toBe(true)
    expect(listMcpTools().some((t) => t.name === 'get_building_guide')).toBe(true)
  })
})
