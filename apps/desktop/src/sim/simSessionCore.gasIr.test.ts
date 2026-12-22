// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig, SimWorldInput } from './simTypes'

/*
 * MQ-135 and IR obstacle sensor through the session core: an Uno sketch prints analogRead(A0),
 * the MQ-135's DO and the obstacle sensor's OUT every 100 ms (gas-ir-uno.ino).
 */
const HEX = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/emulators/src/fixtures/gas-ir-uno.hex',
  ),
  'utf8',
)

const part = (id: string, partId: string, position: [number, number, number]) =>
  ({
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties: {},
    pinLabels: {},
  }) as PartInstance

/** The obstacle sensor sits at the origin 1 m up and looks along +X; a person stands at `personX`. */
function world(personX: number): SimWorldInput {
  return {
    environment: {
      temperatureC: 22,
      humidityPct: 50,
      lightLux: 300,
      people: [
        {
          id: 'p1',
          name: 'Ana',
          waypoints: [[personX, 0, 0]],
          speedPreset: 'walk',
          speedMps: 1,
          loopMode: 'ping-pong',
          paused: false,
          visible: true,
        },
      ],
    },
    scene: { models: [] },
  } as unknown as SimWorldInput
}

function start(personX = 5, sensorCurves?: SimSessionConfig['sensorCurves']) {
  const parts = [
    part('uno', 'uno', [0, 1, 0.3]),
    part('gas', 'mq135', [0, 1, 0.2]),
    part('ir', 'ir_obstacle', [0, 1, 0]),
  ]
  const wires = [
    ['gas', 'VCC', '5V'],
    ['gas', 'GND', 'GND_1'],
    ['gas', 'AO', 'A0'],
    ['gas', 'DO', 'D2'],
    ['ir', 'VCC', '5V'],
    ['ir', 'GND', 'GND_2'],
    ['ir', 'OUT', 'D3'],
  ].map(([from, pin, to], i) => ({
    id: `w${i}`,
    from: { partInstanceId: from!, pinId: pin! },
    to: { partInstanceId: 'uno', pinId: to! },
    color: '#22aa55',
    bends: [],
  }))
  const core = new SimSessionCore({
    seed: 3,
    parts,
    wires,
    contacts: [],
    manifests: parts.map((p) => partCatalog.get(p.partId)!),
    boards: [{ id: 'uno', partId: 'uno', mcu: 'atmega328p', hex: HEX }],
    customBehaviours: [],
    world: world(personX),
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
    sensorCurves,
  } as unknown as SimSessionConfig)
  let serial = ''
  /** The last full line after `ms` more simulated time. */
  const read = (ms = 300) => {
    core.stepSlices(ms)
    for (const c of core.takeSnapshot().uart) serial += String.fromCharCode(...c.bytes)
    const m = [...serial.matchAll(/ao (\d+) do (\d) ir (\d)\r\n/g)].at(-1)!
    return { ao: Number(m[1]), do: Number(m[2]), ir: Number(m[3]) }
  }
  return { core, read }
}

describe('MQ-135 on an Uno', () => {
  it('the slider moves AO, and DO goes LOW above the threshold', () => {
    const { core, read } = start()
    const clean = read()
    expect(clean.ao).toBeGreaterThan(50)
    expect(clean.do).toBe(1)
    core.setSensorValue('gas', 'gasPpm', 3000)
    const smoky = read()
    expect(smoky.ao).toBeGreaterThan(clean.ao + 100)
    expect(smoky.do).toBe(0)
    core.setSensorValue('gas', 'gasPpm', null)
    expect(read()).toEqual(clean)
  })

  it('follows a curve saved in the project', () => {
    const steps = [
      { atHour: 0, value: 400 },
      { atHour: 12, value: 4000 },
    ]
    const { read } = start(5, [
      {
        partInstanceId: 'gas',
        field: 'gasPpm',
        dayLengthSec: 2,
        curve: { kind: 'steps', steps, loop: true },
      },
    ] as unknown as SimSessionConfig['sensorCurves'])
    expect(read(500).do).toBe(1)
    expect(read(1000).do).toBe(0)
  })
})

describe('IR obstacle sensor on an Uno', () => {
  it('goes LOW when a person steps in front, and HIGH when they leave', () => {
    const { core, read } = start(5)
    expect(read().ir).toBe(1)
    core.syncWorld(world(0.35))
    expect(read().ir).toBe(0)
    core.syncWorld(world(1.5))
    expect(read().ir).toBe(1)
  })

  it('"Object in front" triggers it by hand', () => {
    const { core, read } = start()
    core.setTouchActive('ir', true)
    expect(read().ir).toBe(0)
    core.setTouchActive('ir', false)
    expect(read().ir).toBe(1)
  })
})
