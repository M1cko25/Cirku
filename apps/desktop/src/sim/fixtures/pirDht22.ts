import { partCatalog } from '@cirku/parts'
import { computeBreadboardContacts } from '@cirku/parts/breadboard'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import type { SimSessionConfig } from '../simTypes'

/**
 * Uno + DHT22 (D2) + PIR (D3) session config, shared by the sim core tests and the Node
 * benchmark (`tools/perf/sim-bench.mjs`). `hex` is the prebuilt Phase 3 DHT22 + PIR sketch
 * (`packages/emulators/src/fixtures/phase3-pir-dht22-uno.hex`).
 */
function makePart(
  id: string,
  partId: string,
  properties: Record<string, unknown> = {},
  position: [number, number, number] = [0, 0, 0],
): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties,
    pinLabels: {},
  } as PartInstance
}

function wire(id: string, a: string, ap: string, b: string, bp: string): Wire {
  return {
    id,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#e5484d',
    bends: [],
  }
}

/** Uno + DHT22 (D2) + PIR (D3) with a walking person and a fast day/night cycle (4 s = 24 h). */
export function pirDht22Config(hex: string, seed = 1): SimSessionConfig {
  const parts = [
    makePart('uno-1', 'uno'),
    makePart('dht-1', 'dht22', { model: 'DHT22' }, [0, 0.5, 0]),
    makePart(
      'pir-1',
      'pir_hcsr501',
      { delay_s: 0.35, retrigger: false, range_m: 3.0, fov_deg: 60 },
      [0, 0.8, 0],
    ),
  ]
  const wires = [
    wire('w1', 'uno-1', '5V', 'dht-1', 'VCC'),
    wire('w2', 'uno-1', 'GND_1', 'dht-1', 'GND'),
    wire('w3', 'uno-1', 'D2', 'dht-1', 'DATA'),
    wire('w4', 'uno-1', 'IOREF', 'pir-1', 'VCC'),
    wire('w5', 'uno-1', 'GND_2', 'pir-1', 'GND'),
    wire('w6', 'pir-1', 'OUT', 'uno-1', 'D3'),
  ]
  const manifests = ['uno', 'dht22', 'pir_hcsr501'].map((id) => partCatalog.get(id)!)
  return {
    seed,
    parts,
    wires,
    contacts: computeBreadboardContacts(
      parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    ),
    manifests,
    boards: [{ id: 'uno-1', partId: 'uno', mcu: 'atmega328p', hex }],
    customBehaviours: [],
    world: {
      environment: {
        temperatureC: 22,
        humidityPct: 58,
        lightLux: 200,
        dayNight: {
          enabled: true,
          startHour: 3,
          dayLengthPreset: 'custom',
          dayLengthSimSeconds: 4,
        },
        people: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Person',
            waypoints: [
              [-2, 0, 1],
              [2, 0, 1],
            ],
            speedPreset: 'run',
            speedMps: 2,
            loopMode: 'once',
            paused: false,
            visible: true,
          },
        ],
      },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  }
}
