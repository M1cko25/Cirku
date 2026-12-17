import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import {
  CommandError,
  commands,
  createCommandRunner,
  createProjectApi,
  listCommandSchemas,
  type ProjectHost,
  type SimStatusInfo,
} from './index'

const NOW = '2026-12-17T00:00:00.000Z'
const BLINK =
  'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }\n'

/** A host with a fake simulation: Run makes D13 and the LED toggle, Serial prints "blink". */
function stubHost(getProject: () => ReturnType<typeof createProjectApi>['project']) {
  let sim: SimStatusInfo = { status: 'idle', speed: 1, simTimeSeconds: 0, error: null }
  const compiled: string[] = []
  const host: ProjectHost = {
    listParts: () => [{ id: 'uno', name: 'Arduino Uno', category: 'boards', fidelity: 'high' }],
    getPartDatasheet: (id) =>
      id === 'uno'
        ? {
            id,
            name: 'Arduino Uno',
            category: 'boards',
            fidelity: 'high',
            properties: {},
            pins: [{ id: 'D13', label: 'D13', type: 'digital' }],
          }
        : null,
    async compile(boardId) {
      compiled.push(boardId)
      return { boardId, ok: true, sizeBytes: 924, diagnostics: [], summary: 'mock compile' }
    },
    lastCompileReport: () => null,
    async start() {
      sim = { ...sim, status: 'running', simTimeSeconds: 2 }
      return sim
    },
    pause: () => (sim = { ...sim, status: 'paused' }),
    async step() {
      return (sim = { ...sim, status: 'paused' })
    },
    stop: () => (sim = { ...sim, status: 'idle', simTimeSeconds: 0 }),
    setSpeed: (speed) => (sim = { ...sim, speed }),
    status: () => sim,
    readSerial: () => [{ id: 1, timeSeconds: 0.5, text: 'blink' }],
    readTerminal: () => [],
    readPins(partId) {
      const all = {
        'uno-1': { D13: { label: '5 V', tone: 'high' as const } },
        'led-1': { anode: { label: '1.8 V', tone: 'analog' as const } },
      }
      return partId ? { [partId]: ((all as Record<string, unknown>)[partId] ?? {}) as never } : all
    },
    mqttMessages: () => [],
    sensorValues: () => [],
    screenshot: async () => ({ mimeType: 'image/png', base64: '' }),
    async triggerEvent() {},
    checkCircuit() {
      // LED needs a resistor: fake rule on the document
      const hasResistor = getProject().parts.some((p) => p.partId === 'resistor')
      const hasLed = getProject().parts.some((p) => p.partId === 'led_5mm')
      return hasLed && !hasResistor
        ? [{ severity: 'warning', message: 'LED 1 has no resistor in series', partIds: ['led-1'] }]
        : []
    },
  }
  return { host, compiled }
}

function setup(access?: 'read' | 'read-write') {
  const api = createProjectApi(createEmptyProject({ id: 'p1', name: 'Blink', now: NOW }))
  const { host, compiled } = stubHost(() => api.project)
  return { api, compiled, runner: createCommandRunner({ api, host, access }) }
}

describe('command definitions', () => {
  it('has unique snake_case names, an input and an output schema, and a description', () => {
    const names = commands.map((c) => c.name)
    expect(new Set(names).size).toBe(names.length)
    for (const c of commands) {
      expect(c.name).toMatch(/^[a-z][a-z0-9_]*$/)
      expect(c.description.length).toBeGreaterThan(10)
      expect(c.input.safeParse).toBeTypeOf('function')
      expect(c.output.safeParse).toBeTypeOf('function')
      if (c.mutates) expect(c.readOnly).toBe(false)
    }
  })

  it('covers every command group of the plan', () => {
    const groups = new Set(commands.map((c) => c.group))
    for (const g of ['inspect', 'build', 'code', 'run', 'observe', 'world', 'test']) {
      expect(groups.has(g as never)).toBe(true)
    }
  })

  it('exports JSON Schema for every public command', () => {
    const list = listCommandSchemas()
    expect(list.map((c) => c.name)).not.toContain('restore_part')
    expect(list.length).toBe(commands.length - 1)
    const connect = list.find((c) => c.name === 'connect_pins')!
    expect(connect.inputSchema.type).toBe('object')
    expect(connect.inputSchema.required).toEqual(expect.arrayContaining(['from', 'to']))
    expect(connect.readOnly).toBe(false)
    expect(list.find((c) => c.name === 'read_pins')!.readOnly).toBe(true)
    expect(list.find((c) => c.name === 'set_part_property')!.aliases).toContain('set_property')
    expect(() => JSON.stringify(list)).not.toThrow()
  })
})

describe('validation', () => {
  it('rejects bad input with a readable message and changes nothing', async () => {
    const { runner, api } = setup()
    await expect(runner.invoke('add_part', { id: 'x' })).rejects.toThrow(
      /Invalid input for add_part/,
    )
    await expect(runner.invoke('set_speed', { speed: 3 })).rejects.toBeInstanceOf(CommandError)
    await expect(runner.invoke('nope', {})).rejects.toThrow(/Unknown command/)
    expect(api.project.parts).toHaveLength(0)
  })

  it('read-only access refuses read-write commands', async () => {
    const { runner } = setup('read')
    await expect(runner.invoke('add_part', { id: 'a', partId: 'uno', name: 'U' })).rejects.toThrow(
      /read-only/,
    )
    await expect(runner.invoke('start', {})).rejects.toThrow(/read-only/)
    await expect(runner.invoke('get_project')).resolves.toMatchObject({ undoable: false })
  })
})

describe('batch and undo', () => {
  it('runs steps as one undo step and rolls back on failure', async () => {
    const { runner, api } = setup()
    await runner.invoke('batch', {
      steps: [
        { name: 'add_part', input: { id: 'a', partId: 'resistor', name: 'R1' } },
        { name: 'add_part', input: { id: 'b', partId: 'resistor', name: 'R2' } },
      ],
    })
    expect(api.project.parts).toHaveLength(2)
    expect(api.history).toHaveLength(1)
    api.undo()
    expect(api.project.parts).toHaveLength(0)
    await expect(
      runner.invoke('batch', {
        steps: [
          { name: 'add_part', input: { id: 'a', partId: 'resistor', name: 'R1' } },
          { name: 'remove_part', input: { id: 'missing' } },
        ],
      }),
    ).rejects.toThrow(/No part/)
    expect(api.project.parts).toHaveLength(0)
  })
})

describe('blink project built only through commands', () => {
  it('builds, wires, writes code, compiles (mocked), runs (stub) and reads pins', async () => {
    const { runner, api, compiled } = setup()
    const ai = { author: 'ai' as const }

    const listed = await runner.invoke('list_parts', { search: 'uno' }, ai)
    expect((listed.output as { parts: unknown[] }).parts).toHaveLength(1)
    await runner.invoke('get_part_datasheet', { partId: 'uno' }, ai)

    const uno = await runner.invoke('add_device', { partId: 'uno', id: 'uno-1', name: 'Uno' }, ai)
    expect(uno.undoable).toBe(true)
    expect(uno.changes!.parts.added).toEqual(['uno-1'])
    expect(uno.changes!.devices.added).toEqual(['uno-1'])
    expect(uno.changes!.files.added).toEqual(['uno-1/sketch.ino'])

    const led = await runner.invoke('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED' }, ai)
    // the rule check flags the LED until a resistor is in the circuit
    expect(led.warnings?.[0]?.message).toMatch(/no resistor/)
    const res = await runner.invoke('add_part', { id: 'r-1', partId: 'resistor', name: 'R1' }, ai)
    expect(res.warnings).toBeUndefined()

    await runner.invoke(
      'connect_pins',
      {
        from: { partInstanceId: 'uno-1', pinId: 'D13' },
        to: { partInstanceId: 'r-1', pinId: '1' },
      },
      ai,
    )
    await runner.invoke(
      'connect_pins',
      {
        from: { partInstanceId: 'r-1', pinId: '2' },
        to: { partInstanceId: 'led-1', pinId: 'anode' },
      },
      ai,
    )
    const last = await runner.invoke(
      'connect_pins',
      {
        from: { partInstanceId: 'led-1', pinId: 'cathode' },
        to: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      },
      ai,
    )
    expect(last.changes!.wires.added).toEqual(['wire-3'])

    const wired = await runner.invoke('get_wiring')
    expect((wired.output as { nets: string[][] }).nets).toHaveLength(3)

    const written = await runner.invoke(
      'write_file',
      { path: 'uno-1/sketch.ino', content: BLINK },
      ai,
    )
    expect(written.changes!.files.changed).toEqual(['uno-1/sketch.ino'])
    expect(api.project.files[0]!.content).toBe(BLINK)

    const built = await runner.invoke('compile', { boardId: 'uno-1' }, ai)
    expect(built.output).toMatchObject({ ok: true })
    expect(built.undoable).toBe(false)
    expect(compiled).toEqual(['uno-1'])

    await runner.invoke('start', {}, ai)
    const pins = (await runner.invoke('read_pins', {}, ai)).output as {
      pins: Record<string, Record<string, { tone: string }>>
    }
    expect(pins.pins['uno-1']!.D13!.tone).toBe('high')

    const report = (
      await runner.invoke('run_test_suite', {
        name: 'blink',
        assertions: [
          { kind: 'pin_tone', partId: 'uno-1', pinId: 'D13', tone: 'high' },
          { kind: 'serial_contains', boardId: 'uno-1', text: 'blink' },
          { kind: 'sim_time_at_least', seconds: 1 },
        ],
      })
    ).output as { passed: boolean }
    expect(report.passed).toBe(true)
    const failing = await runner.invoke('assert', {
      kind: 'pin_tone',
      partId: 'uno-1',
      pinId: 'D13',
      tone: 'low',
    })
    expect(failing.output).toMatchObject({ passed: false })
    expect((await runner.invoke('get_test_report')).output).toMatchObject({
      report: { name: 'blink', passed: true },
    })
    await runner.invoke('stop', {})

    // every change by the assistant is one undo step marked `ai`
    expect(api.history.every((h) => h.author === 'ai')).toBe(true)
    expect(api.history).toHaveLength(7)
    while (api.undo());
    expect(api.project.parts).toHaveLength(0)
    expect(api.project.files).toHaveLength(0)
    expect(api.project.devices).toHaveLength(0)
    expect(api.project.wires).toHaveLength(0)
  })
})

describe('guardChange', () => {
  it('refuses document changes with the reason, but still runs reads', async () => {
    const api = createProjectApi(createEmptyProject({ id: 'p', name: 'x', now: NOW }))
    const { host } = stubHost(() => api.project)
    const runner = createCommandRunner({ api, host, guardChange: () => 'locked' })
    await expect(runner.invoke('add_part', { id: 'a', partId: 'uno', name: 'U' })).rejects.toThrow(
      'locked',
    )
    await expect(runner.invoke('get_project')).resolves.toBeDefined()
    expect(api.project.parts).toHaveLength(0)
  })
})
