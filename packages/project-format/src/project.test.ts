import { describe, expect, it } from 'vitest'
import {
  PROJECT_SCHEMA_VERSION,
  createEmptyProject,
  parseProject,
  serializeProject,
  type ProjectDocument,
} from './index'

const NOW = '2026-12-15T00:00:00.000Z'

function sampleProject(): ProjectDocument {
  const p = createEmptyProject({ id: 'p1', name: 'Blink', now: NOW })
  p.parts.push(
    {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: { D13: 'LED' },
    },
    {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'Red LED',
      transform: { position: [0.05, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: { color: 'red' },
      pinLabels: {},
    },
  )
  p.devices.push({
    id: 'dev-1',
    partInstanceId: 'uno-1',
    language: 'arduino',
    mainFile: 'uno-1/main.ino',
  })
  p.wires.push({
    id: 'w1',
    from: { partInstanceId: 'uno-1', pinId: 'D13' },
    to: { partInstanceId: 'led-1', pinId: 'anode' },
    color: '#ff0000',
    bends: [],
  })
  p.files.push({ path: 'uno-1/main.ino', content: 'void setup() {}\nvoid loop() {}\n' })
  return p
}

describe('project format v1', () => {
  it('creates a valid empty project', () => {
    const p = createEmptyProject({ id: 'p1', now: NOW })
    expect(p.schemaVersion).toBe(PROJECT_SCHEMA_VERSION)
    expect(parseProject(serializeProject(p))).toEqual({ ok: true, project: p })
  })

  it('survives a save/open round trip with parts, wires, devices and files', () => {
    const p = sampleProject()
    const text = serializeProject(p)
    const back = parseProject(text)
    expect(back).toEqual({ ok: true, project: p })
    if (back.ok) expect(serializeProject(back.project)).toBe(text)
  })

  it('reports invalid JSON and invalid data without throwing', () => {
    expect(parseProject('{nope')).toMatchObject({ ok: false, error: 'The file is not valid JSON.' })
    const bad = JSON.parse(serializeProject(sampleProject()))
    bad.parts[0].transform.position = [0, 'x', 0]
    const result = parseProject(JSON.stringify(bad))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0]).toContain('parts.0.transform.position.1')
  })

  it('refuses files from a newer Cirku', () => {
    const future = { ...sampleProject(), schemaVersion: PROJECT_SCHEMA_VERSION + 1 }
    const result = parseProject(JSON.stringify(future))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('newer Cirku')
  })

  it('supports orbit, top, and front camera presets', () => {
    for (const preset of ['orbit', 'top', 'front'] as const) {
      const p = createEmptyProject({ id: 'p1', now: NOW })
      p.scene.camera = { preset, position: [0, 0.2, 0.4], target: [0, 0, 0] }
      const back = parseProject(serializeProject(p))
      expect(back).toEqual({ ok: true, project: p })
    }
  })
})

describe('jumper wire end types (Jumper Wires v1)', () => {
  it('round-trips optional endA/endB and still opens wires that have none', () => {
    const p = sampleProject()
    const plain = parseProject(serializeProject(p))
    expect(plain).toEqual({ ok: true, project: p })
    expect(p.wires[0]).not.toHaveProperty('endA')

    p.wires[0] = { ...p.wires[0]!, endA: 'female', endB: 'male' }
    const back = parseProject(serializeProject(p))
    expect(back).toEqual({ ok: true, project: p })
  })

  it('rejects an unknown end type', () => {
    const p = sampleProject()
    const bad = { ...p, wires: [{ ...p.wires[0]!, endA: 'pin' as never }] }
    expect(() => serializeProject(bad)).toThrow()
  })
})

describe('mounted boards (format 2, ADR-091)', () => {
  it('round-trips a part mounted on a host', () => {
    const p = sampleProject()
    p.parts.push({
      id: 'shield-1',
      partId: 'shield_sensor_v5',
      name: 'Sensor shield',
      transform: { position: [0, 0.0101, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: {},
      mount: { hostId: 'uno-1', header: 'arduino_r3' },
    })
    const back = parseProject(serializeProject(p))
    expect(back).toEqual({ ok: true, project: p })
    if (back.ok)
      expect(back.project.parts[2]!.mount).toEqual({ hostId: 'uno-1', header: 'arduino_r3' })
  })

  it('opens a format 1 file (no mounts) and upgrades it to format 2', () => {
    expect(PROJECT_SCHEMA_VERSION).toBe(2)
    const old = { ...sampleProject(), schemaVersion: 1 }
    const result = parseProject(JSON.stringify(old))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.project.schemaVersion).toBe(2)
      expect(result.project.parts.every((part) => part.mount === undefined)).toBe(true)
      expect(result.project.wires).toEqual(old.wires)
    }
  })

  it('rejects a mount with no host', () => {
    const p = sampleProject()
    const bad = JSON.parse(serializeProject(p))
    bad.parts[1].mount = { header: 'arduino_r3' }
    expect(parseProject(JSON.stringify(bad)).ok).toBe(false)
  })
})
