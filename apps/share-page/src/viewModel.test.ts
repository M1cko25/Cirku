import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { createEmptyProject, createWaterItem, type ProjectDocument } from '@cirku/project-format'
import {
  assetRefs,
  boardFiles,
  buildViewerProject,
  colorName,
  copyCamera,
  parseSharedDocument,
  signedUrl,
  wiresOfPart,
  type CatalogLookup,
} from './viewModel'

const catalog: CatalogLookup = (partId) => {
  if (partId === 'uno') {
    return {
      manifest: {
        id: 'uno',
        name: 'Uno R3 compatible',
        category: 'boards',
        fidelity: 'cycle-accurate',
        pins: [
          { id: 'D13', label: '13', type: 'digital' },
          { id: 'GND', label: 'GND', type: 'gnd' },
        ],
      },
      modelUrl: '/uno.glb',
    }
  }
  if (partId === 'led') {
    return {
      manifest: {
        id: 'led',
        name: 'LED',
        category: 'lights',
        fidelity: 'ideal',
        properties: { color: 'red' },
        pins: [
          { id: 'A', label: 'anode', type: 'digital' },
          { id: 'K', label: 'cathode', type: 'gnd' },
        ],
      },
      modelUrl: '/led.glb',
      datasheet: 'https://example.com/led.pdf',
    }
  }
  return undefined
}

function sample(): ProjectDocument {
  const doc = createEmptyProject({ id: 'p1', now: '2026-12-21T00:00:00.000Z', name: 'Blink' })
  const t = {
    position: [0, 0, 0] as [number, number, number],
    rotation: [0, 0, 0, 1] as [number, number, number, number],
    scale: 1,
  }
  doc.parts = [
    { id: 'uno-1', partId: 'uno', name: 'Uno', transform: t, properties: {}, pinLabels: {} },
    {
      id: 'led-1',
      partId: 'led',
      name: 'LED',
      transform: t,
      properties: { color: 'green' },
      pinLabels: {},
    },
    {
      id: 'x-1',
      partId: 'my_ai_part',
      name: 'Gizmo',
      transform: t,
      properties: {},
      pinLabels: { P1: 'signal' },
    },
  ]
  doc.devices = [
    { id: 'dev-1', partInstanceId: 'uno-1', language: 'arduino', mainFile: 'uno-1/main.ino' },
  ]
  doc.wires = [
    {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'led-1', pinId: 'A' },
      color: '#d62828',
      bends: [],
    },
    {
      id: 'w2',
      from: { partInstanceId: 'led-1', pinId: 'K' },
      to: { partInstanceId: 'x-1', pinId: 'P1' },
      color: '#111111',
      bends: [],
      style: 'straight',
    },
  ]
  doc.files = [
    { path: 'uno-1/main.ino', content: 'void setup() {}' },
    { path: 'uno-1/util.h', content: '// util' },
    { path: 'pi-1/main.py', content: 'print(1)' },
  ]
  return doc
}

describe('water in a shared project', () => {
  it('shows tanks and hoses at rest, and nothing for a project without water', () => {
    const doc = sample()
    expect(buildViewerProject(doc, catalog).water).toBeNull()
    doc.environment.water = {
      rain: 'heavy',
      items: [createWaterItem({ id: 'tank', kind: 'tank', existing: [] })],
    }
    const { water } = buildViewerProject(doc, catalog)
    expect(water!.items).toHaveLength(1)
    expect(water!.rain).toBe('off')
  })
})

describe('buildViewerProject', () => {
  const vp = buildViewerProject(sample(), catalog)

  it('lists parts with type, model and pins', () => {
    expect(vp.parts.map((p) => p.name)).toEqual(['Uno', 'LED', 'Gizmo'])
    const uno = vp.parts[0]!
    expect(uno.typeName).toBe('Uno R3 compatible')
    expect(uno.modelUrl).toBe('/uno.glb')
    expect(uno.pins.find((p) => p.id === 'D13')?.connectedTo).toEqual(['LED anode'])
    expect(uno.pins.find((p) => p.id === 'GND')?.connectedTo).toEqual([])
  })

  it('uses the part colour override and a datasheet link only when it is a URL', () => {
    const led = vp.parts[1]!
    expect(led.ledColor).toBe('green')
    expect(led.datasheet).toBe('https://example.com/led.pdf')
    expect(vp.parts[0]!.datasheet).toBeNull()
  })

  it('shows custom parts as labelled boxes and lists only their wired pins', () => {
    const gizmo = vp.parts[2]!
    expect(gizmo.custom).toBe(true)
    expect(gizmo.typeName).toBe('Custom part')
    expect(gizmo.modelUrl).toBeUndefined()
    expect(gizmo.pins).toEqual([
      { id: 'P1', label: 'signal', type: 'pin', connectedTo: ['LED cathode'] },
    ])
    expect(vp.boxParts).toEqual(['Gizmo'])
  })

  it('builds readable wire labels with the colour name', () => {
    expect(vp.wires[0]!.label).toBe('Uno 13 → LED anode (red wire)')
    expect(vp.wires[1]!.label).toBe('LED cathode → Gizmo signal (black wire)')
    expect(vp.wires[1]!.style).toBe('straight')
    expect(vp.wires[0]!.style).toBe('curved')
    expect(wiresOfPart(vp.wires, 'led-1').map((w) => w.id)).toEqual(['w1', 'w2'])
  })

  it('gives each board its main file first, then siblings in its folder', () => {
    expect(vp.boards).toHaveLength(1)
    const b = vp.boards[0]!
    expect(b.name).toBe('Uno')
    expect(b.languageLabel).toBe('Arduino C++')
    expect(b.files.map((f) => f.name)).toEqual(['main.ino', 'util.h'])
  })
})

describe('moving objects', () => {
  it('stand at the start of their path, facing along it', () => {
    const doc = sample()
    doc.environment.people = [
      {
        id: 'car-1',
        name: 'Car 1',
        kind: 'car',
        waypoints: [
          [1, 0, 2],
          [3, 0, 2],
        ],
        speedMps: 1,
        loopMode: 'loop',
        visible: true,
      } as NonNullable<ProjectDocument['environment']['people']>[0],
    ]
    const [car] = buildViewerProject(doc, catalog).movers
    expect(car).toMatchObject({ id: 'car-1', kind: 'car', position: [1, 0, 2], visible: true })
    expect(car!.yawRad).toBeCloseTo(Math.PI / 2)
  })
})

describe('helpers', () => {
  it('names wire colours', () => {
    expect(colorName('#ff0000')).toBe('red')
    expect(colorName('#1d4ed8')).toBe('blue')
    expect(colorName('nonsense')).toBe('coloured')
  })

  it('handles a top-level main file and a missing one', () => {
    const doc = sample()
    doc.files = [
      { path: 'main.ino', content: 'x' },
      { path: 'other.ino', content: 'y' },
    ]
    expect(boardFiles(doc, 'main.ino').map((f) => f.path)).toEqual(['main.ino'])
    expect(boardFiles(doc, 'gone.ino')).toEqual([])
  })

  it('collects cirku-asset refs and builds absolute signed URLs', () => {
    const doc = sample()
    doc.scene.models = [
      {
        id: 'm1',
        name: 'Room',
        sourceFileName: 'room.glb',
        sourceFormat: 'glb',
        unitScale: 'm',
        glbBase64: 'cirku-asset:models/u1/room.glb',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
        orientationDeg: [0, 0, 0],
        locked: true,
        visible: true,
        role: 'room',
        sizeM: [1, 1, 1],
        triangleCount: 10,
      },
    ]
    expect(assetRefs(doc)).toEqual(['cirku-asset:models/u1/room.glb'])
    expect(buildViewerProject(doc, catalog).models[0]!.glbBase64).toContain('cirku-asset:')
    expect(signedUrl('http://x/', '/storage/v1/object/sign/models/a?token=t')).toBe(
      'http://x/storage/v1/object/sign/models/a?token=t',
    )
  })

  it('copies the shared camera out of a Vue proxy', () => {
    const shared = reactive(sample().scene.camera)
    const copy = copyCamera(shared)
    expect(copy).toEqual(sample().scene.camera)
    copy.position[0] += 1
    expect(shared.position).toEqual(sample().scene.camera.position)
  })

  it('validates the shared document', () => {
    expect(parseSharedDocument(sample())?.name).toBe('Blink')
    expect(parseSharedDocument({ nope: true })).toBeNull()
    expect(parseSharedDocument(null)).toBeNull()
  })
})
