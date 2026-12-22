import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import { BUILDING_GUIDE } from './commands/guide'
import { createCommandRunner, createProjectApi } from './index'
import { listMcpTools } from './mcp'
import { registry } from './registry'
import { guideControlExamples, keypad4x3Example } from './testing/controlExamples'
import { stubHost } from './testing/stubHost'

function setup() {
  const now = '2026-12-22T00:00:00.000Z'
  const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'Guide', now }))
  return { runner: createCommandRunner({ api, host: stubHost(() => api.project).host }) }
}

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

  it('covers shields, base boards, HATs, cameras and logic chips', () => {
    for (const heading of [
      '## 3b. Shields: mount them, do not wire them',
      '## 3c. Base boards',
      '## 3d. Raspberry Pi HATs',
      '## 3e. Cameras',
      '## 3f. Quick rules: shields, base boards, HATs, cameras and logic chips',
    ]) {
      expect(BUILDING_GUIDE).toContain(heading)
    }
    // mount, don't wire
    expect(BUILDING_GUIDE).toContain('**Mount, do not wire, when a board seats on a header.**')
    expect(BUILDING_GUIDE).toContain('Never wire those')
    // pin conflicts between stacked boards
    expect(BUILDING_GUIDE).toContain('**Check the pin conflicts of a stack before you build it.**')
    expect(BUILDING_GUIDE).toContain('both use D4')
    // ICs need VCC and GND
    expect(BUILDING_GUIDE).toContain('**Logic ICs need VCC and GND wired**')
    // cameras
    expect(BUILDING_GUIDE).toContain('**The ESP32-CAM sits on its base**')
    expect(BUILDING_GUIDE).toContain('**The Pi camera goes on the CSI ribbon**')
    // every Phase 9 template is named
    for (const name of [
      'Sensor shield + servo',
      'LCD keypad menu',
      'Motor shield car',
      'Ethernet web server',
      'Sense HAT weather',
      'ESP32-CAM stream',
      'half adder',
    ]) {
      expect(BUILDING_GUIDE).toContain(name)
    }
  })

  it('shows controls with examples that are valid as they stand', async () => {
    const examples = [...guideControlExamples(), keypad4x3Example()]
    expect(examples).toHaveLength(3)
    const { runner } = setup()
    for (const example of examples) {
      const made = (await runner.invoke('create_custom_part', example, { author: 'ai' })).output
      expect(made).toMatchObject({ valid: true, errors: [] })
      expect((made as { controls: unknown[] }).controls).toHaveLength(
        (example.controls as unknown[]).length,
      )
    }
  })

  it('is a read-only tool every MCP client gets', () => {
    expect(registry.get('get_building_guide')?.readOnly).toBe(true)
    expect(listMcpTools().some((t) => t.name === 'get_building_guide')).toBe(true)
  })
})
