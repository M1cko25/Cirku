import { describe, expect, it } from 'vitest'
import { createEmptyProject, projectSchema } from '@cirku/project-format'
import { CommandError, commands, createProjectApi, type Invocation } from './index'

const NOW = '2026-12-15T00:00:00.000Z'
const fresh = () => createEmptyProject({ id: 'p1', name: 'Test', now: NOW })

/** A project with an Uno, an LED, a wire and a device, built through the API. */
function populated() {
  const api = createProjectApi(fresh())
  api.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
  api.run('add_part', {
    id: 'led-1',
    partId: 'led_5mm',
    name: 'LED',
    transform: { position: [0.05, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
  })
  api.run('add_wire', {
    id: 'w1',
    from: { partInstanceId: 'uno-1', pinId: 'D13' },
    to: { partInstanceId: 'led-1', pinId: 'anode' },
  })
  api.run('add_zone', {
    id: 'z1',
    name: 'Room',
    shape: { kind: 'box', min: [-1, 0, -1], max: [1, 2, 1] },
    fields: { temperatureC: 23, humidityPct: 50, lightLux: 400, soilMoisturePct: 40 },
    enabled: true,
  })
  api.run('add_person', {
    id: 'person-1',
    name: 'Person 1',
    waypoints: [
      [-1, 0, 1],
      [1, 0, 1],
    ],
    speedPreset: 'walk',
    speedMps: 1.2,
    loopMode: 'ping-pong',
    paused: false,
    visible: true,
  })
  api.run('add_model', {
    id: 'model-1',
    name: 'Living Room',
    sourceFileName: 'room.glb',
    sourceFormat: 'glb',
    unitScale: 'm',
    glbBase64: 'Z2xURg==',
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    orientationDeg: [0, 0, 0],
    locked: true,
    visible: true,
    role: 'room',
    sizeM: [4, 2.6, 3.5],
    triangleCount: 1200,
  })
  api.run('add_dashboard_widget', {
    id: 'dw-1',
    type: 'gauge',
    x: 0,
    y: 0,
    w: 3,
    h: 3,
    topic: 'home/temp',
  })
  const withDevice = {
    ...api.project,
    devices: [
      { id: 'd1', partInstanceId: 'uno-1', language: 'arduino' as const, mainFile: 'main.ino' },
    ],
    files: [{ path: 'main.ino', content: 'void setup() {}' }],
  }
  return createProjectApi(withDevice)
}

const partBase = {
  transform: { position: [0.2, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
  properties: {},
  pinLabels: {},
}

const cases: [string, Invocation][] = [
  ['rename_project', { name: 'rename_project', input: { name: 'Greenhouse' } }],
  ['add_part', { name: 'add_part', input: { id: 'btn-1', partId: 'button_6x6', name: 'Button' } }],
  [
    'duplicate_part',
    {
      name: 'duplicate_part',
      input: { sourceId: 'led-1', newId: 'led-2', name: 'LED 2' },
    },
  ],
  ['remove_part', { name: 'remove_part', input: { id: 'uno-1' } }],
  [
    'add_content',
    {
      name: 'add_content',
      input: {
        parts: [{ ...partBase, id: 'uno-2', partId: 'uno', name: 'Uno 2' }],
        devices: [
          { id: 'd9', partInstanceId: 'uno-2', language: 'arduino', mainFile: 'uno-2/a.ino' },
        ],
        files: [
          { path: 'uno-2/a.ino', content: 'new' },
          { path: 'main.ino', content: 'replaced' },
        ],
      },
    },
  ],
  [
    'remove_content',
    {
      name: 'remove_content',
      input: { models: ['model-1'], zones: ['z1'], files: [{ path: 'main.ino', content: null }] },
    },
  ],
  [
    'move_part',
    {
      name: 'move_part',
      input: {
        id: 'led-1',
        transform: { position: [0.1, 0, 0.02], rotation: [0, 0.7071, 0, 0.7071], scale: 1 },
      },
    },
  ],
  ['rename_part', { name: 'rename_part', input: { id: 'led-1', name: 'Status LED' } }],
  [
    'set_part_property',
    { name: 'set_part_property', input: { id: 'led-1', key: 'color', value: 'green' } },
  ],
  ['set_pin_label', { name: 'set_pin_label', input: { id: 'uno-1', pinId: 'D2', label: 'BTN' } }],
  [
    'add_wire',
    {
      name: 'add_wire',
      input: {
        id: 'w2',
        from: { partInstanceId: 'uno-1', pinId: 'GND' },
        to: { partInstanceId: 'led-1', pinId: 'cathode' },
      },
    },
  ],
  [
    'update_wire',
    {
      name: 'update_wire',
      input: {
        id: 'w1',
        color: '#2563eb',
        style: 'bent',
        netName: 'LED_DRIVE',
        bendCorner: 'z',
      },
    },
  ],
  ['remove_wire', { name: 'remove_wire', input: { id: 'w1' } }],
  [
    'write_file',
    {
      name: 'write_file',
      input: { path: 'uno-1/sketch.ino', content: 'void setup() {} void loop() {}' },
    },
  ],
  [
    'register_device',
    {
      name: 'register_device',
      input: { id: 'd2', partInstanceId: 'led-1', language: 'arduino', mainFile: 'led.ino' },
    },
  ],
  ['rename_file', { name: 'rename_file', input: { from: 'main.ino', to: 'uno-1/app.ino' } }],
  ['unregister_device', { name: 'unregister_device', input: { partInstanceId: 'uno-1' } }],
  [
    'set_sensor_curve',
    {
      name: 'set_sensor_curve',
      input: {
        partInstanceId: 'uno-1',
        field: 'temperatureC',
        curve: { kind: 'dayNight', min: 18, max: 30 },
        dayLengthSec: 600,
      },
    },
  ],
  [
    'set_real_network',
    {
      name: 'set_real_network',
      input: {
        enabled: true,
        defaultRoute: 'mock',
        hosts: [{ host: 'localhost:3000', route: 'real' }],
      },
    },
  ],
  [
    'update_environment',
    {
      name: 'update_environment',
      input: {
        temperatureC: 28,
        dayNight: {
          enabled: true,
          startHour: 8,
          dayLengthPreset: '1m',
          dayLengthSimSeconds: 60,
        },
      },
    },
  ],
  [
    'add_zone',
    {
      name: 'add_zone',
      input: {
        id: 'z2',
        name: 'Plant pot',
        shape: { kind: 'box', min: [0, 0, 0], max: [0.4, 0.4, 0.4] },
        fields: { soilMoisturePct: 75 },
        enabled: true,
      },
    },
  ],
  [
    'update_zone',
    {
      name: 'update_zone',
      input: { id: 'z1', name: 'Kitchen', fields: { temperatureC: 27 } },
    },
  ],
  ['remove_zone', { name: 'remove_zone', input: { id: 'z1' } }],
  [
    'add_person',
    {
      name: 'add_person',
      input: {
        id: 'person-2',
        name: 'Person 2',
        waypoints: [
          [0, 0, 0],
          [0, 0, 2],
        ],
        speedPreset: 'run',
        speedMps: 2.6,
        loopMode: 'loop',
        paused: false,
        visible: true,
      },
    },
  ],
  [
    'update_person',
    {
      name: 'update_person',
      input: { id: 'person-1', paused: true, speedPreset: 'slow', speedMps: 0.7 },
    },
  ],
  ['add_moving_object', { name: 'add_moving_object', input: { kind: 'car', sizeM: 0.3 } }],
  [
    'update_moving_object',
    {
      name: 'update_moving_object',
      input: { id: 'person-1', kind: 'ball', warm: true, sizeM: 0.5 },
    },
  ],
  ['remove_moving_object', { name: 'remove_moving_object', input: { id: 'person-1' } }],
  ['remove_person', { name: 'remove_person', input: { id: 'person-1' } }],
  [
    'add_model',
    {
      name: 'add_model',
      input: {
        id: 'model-2',
        name: 'Table',
        sourceFileName: 'table.stl',
        sourceFormat: 'stl',
        unitScale: 'mm',
        glbBase64: 'Z2xURg==',
        transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
        orientationDeg: [0, 0, 0],
        locked: false,
        visible: true,
        role: 'obstacle',
        sizeM: [1.2, 0.75, 0.6],
        triangleCount: 480,
      },
    },
  ],
  [
    'update_model',
    {
      name: 'update_model',
      input: {
        id: 'model-1',
        locked: false,
        setup: {
          surfaces: [{ meshName: 'Wall_North', material: 'concrete' }],
          mountPoints: [
            { id: 'mp-1', name: 'Wall above door', position: [0, 2.1, -1.7], normal: [0, 0, 1] },
          ],
          movingParts: [
            {
              id: 'mv-1',
              name: 'Front door',
              meshName: 'Door',
              kind: 'hinge',
              axis: 'y',
              min: 0,
              max: 90,
              value: 0,
            },
          ],
          colliders: [{ id: 'col-1', min: [-2, 0, -1.75], max: [2, 2.6, 1.75], kind: 'room' }],
        },
      },
    },
  ],
  ['remove_model', { name: 'remove_model', input: { id: 'model-1' } }],
  [
    'add_dashboard_widget',
    {
      name: 'add_dashboard_widget',
      input: { id: 'dw-2', type: 'switch', x: 6, y: 0, w: 3, h: 2, topic: 'home/lamp' },
    },
  ],
  [
    'update_dashboard_widget',
    {
      name: 'update_dashboard_widget',
      input: { id: 'dw-1', title: 'Temp', unit: '°C', min: 0, max: 50, field: 'temp' },
    },
  ],
  [
    'move_dashboard_widget',
    { name: 'move_dashboard_widget', input: { id: 'dw-1', x: 4, y: 2, w: 4 } },
  ],
  ['remove_dashboard_widget', { name: 'remove_dashboard_widget', input: { id: 'dw-1' } }],
]

/** Covered in commands.test.ts (batch, undo and the blink project). */
// Mounting commands are covered in mounting.test.ts.
const COVERED_ELSEWHERE = new Set([
  'add_device',
  'connect_pins',
  'batch',
  'mount_part',
  'unmount_part',
  'restore_mount',
  // water.test.ts
  'add_water_item',
  'update_water_item',
  'remove_water_item',
  'add_hose',
  'remove_hose',
  'set_rain',
  'place_in_water',
  'restore_water',
  // fire.test.ts
  'add_fire_item',
  'update_fire_item',
  'remove_fire_item',
  'set_smoke_room',
  'restore_fire',
])

describe('commands: execute, undo, redo', () => {
  it.each(cases)('%s round-trips', (_, call) => {
    const api = populated()
    const before = api.project
    api.run(call.name, call.input)
    const after = api.project
    expect(after).not.toEqual(before)
    expect(projectSchema.safeParse(after).success).toBe(true)
    expect(api.undo()).toBe(true)
    expect(api.project).toEqual(before)
    expect(api.redo()).toBe(true)
    expect(api.project).toEqual(after)
  })

  it('remove_part takes its wires and device with it, and undo brings them back in place', () => {
    const api = populated()
    const before = api.project
    api.run('remove_part', { id: 'uno-1' })
    expect(api.project.wires).toEqual([])
    expect(api.project.devices).toEqual([])
    api.undo()
    expect(api.project).toEqual(before)
  })

  it('duplicate_part clones properties and pinLabels, offsets 2 cm by default, and undoes in one step', () => {
    const api = populated()
    api.run('set_part_property', { id: 'led-1', key: 'color', value: 'blue' })
    api.run('set_pin_label', { id: 'led-1', pinId: 'anode', label: 'Status' })
    const before = api.project

    api.run('duplicate_part', { sourceId: 'led-1', newId: 'led-2', name: 'LED 2' })
    const copy = api.project.parts.find((p) => p.id === 'led-2')
    expect(copy).toBeDefined()
    expect(copy?.partId).toBe('led_5mm')
    expect(copy?.name).toBe('LED 2')
    expect(copy?.transform.position).toEqual([0.07, 0, 0])
    expect(copy?.properties).toEqual({ color: 'blue' })
    expect(copy?.pinLabels).toEqual({ anode: 'Status' })

    // Mutating the copy does not touch the original
    api.run('set_part_property', { id: 'led-2', key: 'color', value: 'green' })
    expect(api.project.parts.find((p) => p.id === 'led-1')?.properties.color).toBe('blue')

    // Undo property change, then undo duplicate_part
    api.undo()
    api.undo()
    expect(api.project).toEqual(before)
  })

  it('rename_file moves the device main file with it and refuses clashes', () => {
    const api = populated()
    api.run('write_file', { path: 'other.ino', content: '' })
    api.run('rename_file', { from: 'main.ino', to: 'uno-1/app.ino' })
    expect(api.project.files.map((f) => f.path)).toEqual(['uno-1/app.ino', 'other.ino'])
    expect(api.project.devices[0]?.mainFile).toBe('uno-1/app.ino')
    expect(() => api.run('rename_file', { from: 'uno-1/app.ino', to: 'other.ino' })).toThrow(
      CommandError,
    )
    expect(() => api.run('rename_file', { from: 'missing.ino', to: 'x.ino' })).toThrow(CommandError)
  })

  it('add_content refuses ids that are taken and wires to nowhere', () => {
    const api = populated()
    const part = { ...partBase, partId: 'uno', name: 'Uno' }
    expect(() => api.run('add_content', { parts: [{ ...part, id: 'uno-1' }] })).toThrow(
      CommandError,
    )
    const end = (partInstanceId: string) => ({ partInstanceId, pinId: 'D1' })
    const wire = { id: 'w9', color: '#ff0000', bends: [], from: end('uno-2'), to: end('gone') }
    expect(() =>
      api.run('add_content', { parts: [{ ...part, id: 'uno-2' }], wires: [wire] }),
    ).toThrow(CommandError)
  })

  it('every mutating command is covered by a test case', () => {
    const tested = new Set(cases.map(([n]) => n))
    const untested = commands.filter(
      (c) =>
        c.mutates &&
        !tested.has(c.name) &&
        !COVERED_ELSEWHERE.has(c.name) &&
        c.name !== 'restore_part',
    )
    expect(untested.map((c) => c.name)).toEqual([])
  })
})

describe('validation and history', () => {
  it('rejects unknown commands, bad input and duplicate ids', () => {
    const api = populated()
    expect(() => api.run('fly_to_moon', {})).toThrow(CommandError)
    expect(() => api.run('rename_part', { id: 'led-1', name: '' })).toThrow(/Invalid input/)
    expect(() => api.run('add_part', { id: 'led-1', partId: 'x', name: 'x' })).toThrow(
      /already exists/,
    )
    expect(() =>
      api.run('add_wire', {
        id: 'w9',
        from: { partInstanceId: 'nope', pinId: 'A' },
        to: { partInstanceId: 'led-1', pinId: 'B' },
      }),
    ).toThrow(/No part/)
  })

  it('a new change clears redo; load clears history; listeners hear changes', () => {
    const api = createProjectApi(fresh())
    const seen: string[] = []
    const off = api.subscribe((p) => seen.push(p.name))
    api.run('rename_project', { name: 'A' })
    api.undo()
    api.run('rename_project', { name: 'B' })
    expect(api.canRedo).toBe(false)
    api.load(fresh())
    expect(api.canUndo).toBe(false)
    off()
    api.run('rename_project', { name: 'C' })
    expect(seen).toEqual(['A', 'Test', 'B', 'Test'])
  })

  it('never changes the document it was given', () => {
    const start = fresh()
    const copy = JSON.parse(JSON.stringify(start)) as typeof start
    const api = createProjectApi(start)
    api.run('add_part', { id: 'x', partId: 'uno', name: 'Uno' })
    api.run('rename_project', { name: 'Z' })
    expect(start).toEqual(copy)
  })

  it('tracks dirty state across edits, undo/redo, markSaved, and camera updates', () => {
    const api = createProjectApi(fresh())
    expect(api.isDirty).toBe(false)

    api.setCamera({ preset: 'front', position: [0, 0.15, 0.45], target: [0, 0, 0] })
    expect(api.project.scene.camera.preset).toBe('front')
    expect(api.canUndo).toBe(false)
    expect(api.isDirty).toBe(false)

    api.run('rename_project', { name: 'Lab' })
    expect(api.isDirty).toBe(true)

    api.undo()
    expect(api.isDirty).toBe(false)

    api.redo()
    expect(api.isDirty).toBe(true)

    api.markSaved()
    expect(api.isDirty).toBe(false)

    api.undo()
    expect(api.isDirty).toBe(true)
    api.run('rename_project', { name: 'Diverged' })
    expect(api.isDirty).toBe(true)
  })

  it('supports loading a recovered project as dirty while clearing undo history', () => {
    const api = createProjectApi(fresh())
    api.run('rename_project', { name: 'Before' })
    expect(api.canUndo).toBe(true)

    api.load(createEmptyProject({ id: 'p2', name: 'Recovered', now: NOW }), { dirty: true })
    expect(api.project.name).toBe('Recovered')
    expect(api.canUndo).toBe(false)
    expect(api.canRedo).toBe(false)
    expect(api.isDirty).toBe(true)

    api.markSaved()
    expect(api.isDirty).toBe(false)
  })
})
