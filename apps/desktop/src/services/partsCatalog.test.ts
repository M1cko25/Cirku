import { describe, expect, it } from 'vitest'
import {
  PART_FILTER_CHIPS,
  filterAndGroupParts,
  getCatalogPart,
  listCatalogParts,
  resolvePartGroup,
} from './partsCatalog'

describe('partsCatalog', () => {
  it('maps manifest categories into the six Editor Shell v1 groups', () => {
    expect(resolvePartGroup({ id: 'uno', category: 'boards' })).toBe('boards')
    expect(resolvePartGroup({ id: 'dht22', category: 'sensors' })).toBe('sensors')
    expect(resolvePartGroup({ id: 'led_5mm', category: 'basic' })).toBe('output')
    expect(resolvePartGroup({ id: 'rgb_led_ca', category: 'basic' })).toBe('output')
    expect(resolvePartGroup({ id: 'buzzer_active', category: 'actuators' })).toBe('output')
    expect(resolvePartGroup({ id: 'oled_096_i2c', category: 'displays' })).toBe('output')
    expect(resolvePartGroup({ id: 'neopixel_single', category: 'lights' })).toBe('output')
    expect(resolvePartGroup({ id: 'button_6x6', category: 'input' })).toBe('input')
    expect(resolvePartGroup({ id: 'battery_9v', category: 'power' })).toBe('power')
    expect(resolvePartGroup({ id: 'resistor', category: 'basic' })).toBe('other')
    expect(resolvePartGroup({ id: 'breadboard_830', category: 'prototyping' })).toBe('other')
  })

  it('exposes all 8 filter chips (incl. My parts, step 3.9) and loads parts with thumbnails', () => {
    expect(PART_FILTER_CHIPS.map((c) => c.label)).toEqual([
      'All',
      'Boards',
      'Sensors',
      'Output',
      'Input',
      'Power',
      'Other',
      'My parts',
    ])
    const all = listCatalogParts()
    expect(all.length).toBeGreaterThan(50)
    const uno = getCatalogPart('uno')
    expect(uno?.group).toBe('boards')
    expect(uno?.thumbnailUrl).toBeTruthy()
    expect(uno?.modelUrl).toBeTruthy()
    expect(uno?.pins.length).toBeGreaterThan(0)
  })

  it('uses readable display names for Raspberry Pi cards while keeping manifest names searchable', () => {
    const pi4 = getCatalogPart('pi4b')
    const pi5 = getCatalogPart('pi5')
    expect(pi4?.displayName).toBe('Raspberry Pi 4 B compatible')
    expect(pi5?.displayName).toBe('Raspberry Pi 5 compatible')
    expect(pi4?.displayName).not.toMatch(/^Single-board computer/i)
    expect(pi5?.displayName).not.toMatch(/^Single-board computer/i)

    const all = listCatalogParts()
    const bySbc = filterAndGroupParts(all, 'boards', 'single-board')
    expect(bySbc[0]?.parts.map((p) => p.id)).toEqual(expect.arrayContaining(['pi4b', 'pi5']))
  })

  it('filters by chip and search query and groups results in canonical order', () => {
    const all = listCatalogParts()
    const groupedAll = filterAndGroupParts(all, 'all', '')
    expect(groupedAll.map((s) => s.key)).toEqual([
      'boards',
      'sensors',
      'output',
      'input',
      'power',
      'other',
    ])

    const boardsOnly = filterAndGroupParts(all, 'boards', '')
    expect(boardsOnly).toHaveLength(1)
    expect(boardsOnly[0]?.key).toBe('boards')

    const searchLed = filterAndGroupParts(all, 'output', '5mm')
    expect(searchLed).toHaveLength(1)
    expect(searchLed[0]?.parts.some((p) => p.id === 'led_5mm')).toBe(true)

    expect(filterAndGroupParts(all, 'all', 'definitely-not-a-part')).toEqual([])
  })
})

describe('partsCatalog custom parts (step 3.9)', () => {
  it('merges custom parts, filters "My parts" and extends the manifest catalog', async () => {
    const mod = await import('./partsCatalog')
    const manifest = {
      id: 'custom_thing_ab12',
      name: 'My thing',
      category: 'sensors',
      fidelity: 'behavioural',
      pins: [{ id: 'OUT', label: 'OUT', type: 'digital', voltage: 5 }],
    }
    mod.setCustomCatalog(
      [
        {
          id: manifest.id,
          name: manifest.name,
          displayName: manifest.name,
          category: 'sensors',
          group: 'sensors',
          fidelity: 'behavioural',
          pinCount: 1,
          pins: manifest.pins,
          properties: {},
          custom: { badge: 'AI-made, unverified', source: 'local' },
        },
      ],
      [manifest],
    )
    expect(mod.getCatalogPart(manifest.id)?.custom?.badge).toBe('AI-made, unverified')
    const mine = mod.filterAndGroupParts(mod.listCatalogParts(), 'mine', '')
    expect(mine).toHaveLength(1)
    expect(mine[0]!.label).toBe('My parts')
    expect(mine[0]!.parts.map((p) => p.id)).toEqual([manifest.id])
    expect(mod.getEffectiveManifestCatalog().get(manifest.id)?.name).toBe('My thing')
    expect(mod.getEffectiveManifestCatalog().get('uno')).toBeDefined()
    mod.setCustomCatalog([], [])
    expect(mod.getCatalogPart(manifest.id)).toBeUndefined()
  })
})
