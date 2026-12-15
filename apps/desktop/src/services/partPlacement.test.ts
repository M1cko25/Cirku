import { describe, expect, it } from 'vitest'
import {
  createAddPartPayload,
  createDuplicatePartPayload,
  generateDuplicatePartName,
  generateNextPartName,
  getPartBaseLabel,
} from './partPlacement'

describe('partPlacement', () => {
  it('derives concise base labels for built-in parts and fallbacks', () => {
    expect(getPartBaseLabel('led_5mm')).toBe('LED')
    expect(getPartBaseLabel('uno')).toBe('Uno')
    expect(getPartBaseLabel('dht22')).toBe('DHT22')
    expect(getPartBaseLabel('pi4b')).toBe('Pi 4 B')
    expect(getPartBaseLabel('pi5')).toBe('Pi 5')
    expect(getPartBaseLabel('breadboard_830')).toBe('Breadboard')
    expect(getPartBaseLabel('custom_part', 'Custom Sensor (3.3V) compatible')).toBe('Custom Sensor')
  })

  it('generates sequential part names like LED 1, LED 2 without collisions', () => {
    expect(generateNextPartName('led_5mm', [])).toBe('LED 1')
    expect(generateNextPartName('led_5mm', [{ name: 'LED 1' }])).toBe('LED 2')
    expect(generateNextPartName('led_5mm', [{ name: 'LED 1' }, { name: 'LED 2' }])).toBe('LED 3')
    // Jumps past highest numbered existing part of the same base label
    expect(generateNextPartName('led_5mm', [{ name: 'LED 1' }, { name: 'LED 4' }])).toBe('LED 5')
    // Independent numbering per part type
    expect(generateNextPartName('uno', [{ name: 'LED 1' }, { name: 'LED 2' }])).toBe('Uno 1')
  })

  it('builds a valid add_part payload from a ghost landing pose', () => {
    const payload = createAddPartPayload({
      id: 'part-test-1',
      partId: 'dht22',
      existingParts: [{ name: 'DHT22 1' }],
      position: [0.025, 0.0085, -0.01],
      yawRad: Math.PI / 2,
    })

    expect(payload.id).toBe('part-test-1')
    expect(payload.partId).toBe('dht22')
    expect(payload.name).toBe('DHT22 2')
    expect(payload.transform.position).toEqual([0.025, 0.0085, -0.01])
    expect(payload.transform.scale).toBe(1)
    expect(payload.transform.rotation[1]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(payload.transform.rotation[3]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('generates duplicate part names like LED 2 and Status LED 2 without collisions', () => {
    expect(generateDuplicatePartName('LED 1', [{ name: 'LED 1' }])).toBe('LED 2')
    expect(generateDuplicatePartName('LED 1', [{ name: 'LED 1' }, { name: 'LED 2' }])).toBe('LED 3')
    expect(generateDuplicatePartName('Status LED', [{ name: 'Status LED' }])).toBe('Status LED 2')
    expect(
      generateDuplicatePartName('Status LED', [{ name: 'Status LED' }, { name: 'Status LED 2' }]),
    ).toBe('Status LED 3')
  })

  it('builds a duplicate_part payload offset 2 cm to the side', () => {
    const payload = createDuplicatePartPayload({
      newId: 'led-copy-1',
      source: {
        id: 'led-1',
        name: 'LED 1',
        transform: { position: [0.05, 0.0085, -0.02], rotation: [0, 0.7071, 0, 0.7071], scale: 1 },
      },
      existingParts: [{ name: 'LED 1' }],
    })
    expect(payload.sourceId).toBe('led-1')
    expect(payload.newId).toBe('led-copy-1')
    expect(payload.name).toBe('LED 2')
    expect(payload.transform.position).toEqual([0.07, 0.0085, -0.02])
    expect(payload.transform.rotation).toEqual([0, 0.7071, 0, 0.7071])
  })
})
