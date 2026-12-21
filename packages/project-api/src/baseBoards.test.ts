import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { checkMounts, findMountOffer } from '@cirku/parts/mounting'
import { createEmptyProject, type PartInstance, type Wire } from '@cirku/project-format'
import { solveCircuit } from '@cirku/sim-core'
import { createProjectApi } from './index'

/*
 * 9.13 headless: the ESP32 / NodeMCU base boards as hosts. A DevKit mounts INTO the base, the base's
 * DC input feeds its 5 V and 3.3 V rails through the multi-output regulator, and a board in a base
 * with no input power has no supply.
 */

const fresh = () => createEmptyProject({ id: 'p1', name: 'Bases', now: '2026-12-21T00:00:00.000Z' })

let wireSeq = 0
const wire = (a: string, ap: string, b: string, bp: string): Wire => ({
  id: `w${++wireSeq}`,
  from: { partInstanceId: a, pinId: ap },
  to: { partInstanceId: b, pinId: bp },
  color: '#ef4444',
  bends: [],
})

function bench(api: ReturnType<typeof createProjectApi>, volts: number): void {
  api.run('add_part', {
    id: 'psu',
    partId: 'bench_psu',
    name: 'Bench supply',
    transform: { position: [0.3, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
  })
  api.run('set_part_property', { id: 'psu', key: 'v_set', value: volts })
}

/** A resistor between two pins, so each pin sits on a net with a second member (a lone pin has no net). */
function load(
  api: ReturnType<typeof createProjectApi>,
  id: string,
  a: [string, string],
  b: [string, string],
): Wire[] {
  api.run('add_part', { id, partId: 'resistor', name: id })
  return [wire(id, '1', a[0], a[1]), wire(id, '2', b[0], b[1])]
}

function solve(parts: readonly PartInstance[], wires: readonly Wire[]) {
  return solveCircuit({ parts, wires, catalog: partCatalog })
}

function esp32OnBase() {
  const api = createProjectApi(fresh())
  api.run('add_part', { id: 'base', partId: 'base_esp32_38', name: 'ESP32 base' })
  api.run('add_part', {
    id: 'esp',
    partId: 'esp32_devkit_v1',
    name: 'ESP32',
    mountOn: { hostId: 'base' },
  })
  return api
}

/** Loads on the VIN / 3V3 / G-V-S pins of a base so they show up as nets. */
function probes(api: ReturnType<typeof createProjectApi>): Wire[] {
  return [
    ...load(api, 'l5', ['base', '5V'], ['base', 'GND_1']),
    ...load(api, 'l33', ['base', '3V3'], ['base', 'GND_1']),
    ...load(api, 'lv', ['base', 'D4_V'], ['base', 'D4_G']),
  ]
}

const volts = (r: ReturnType<typeof solve>, part: string, pin: string) =>
  r.getPinNet(part, pin)?.level === 'floating' ? null : (r.getPinNet(part, pin)?.voltage ?? null)

describe('ESP32 38-pin base (9.13)', () => {
  it('takes the 30-pin DevKit into its sockets and unmounts it beside the base', () => {
    const api = esp32OnBase()
    const esp = api.project.parts.find((p) => p.id === 'esp')!
    expect(esp.mount).toEqual({ hostId: 'base', header: 'esp32_devkit_30' })
    expect(esp.transform.position).toEqual([0, 0.0101, 0])
    expect(findMountOffer('base_esp32_38', 'esp32_devkit_30', partCatalog)).toBeDefined()
    expect(checkMounts(api.project.parts, partCatalog)).toEqual([])
    api.run('unmount_part', { id: 'esp' })
    expect(api.project.parts.find((p) => p.id === 'esp')!.mount).toBeUndefined()
  })

  it('moves the DevKit with the base', () => {
    const api = esp32OnBase()
    api.run('move_part', {
      id: 'base',
      transform: { position: [0.2, 0, 0.1], rotation: [0, 0, 0, 1], scale: 1 },
    })
    expect(api.project.parts.find((p) => p.id === 'esp')!.transform.position).toEqual([
      0.2, 0.0101, 0.1,
    ])
  })

  it('12 V on the DC jack gives a 5 V rail, a 3.3 V rail and powers the DevKit', () => {
    const api = esp32OnBase()
    bench(api, 12)
    const probe = probes(api)
    const r = solve(api.project.parts, [
      wire('psu', 'positive', 'base', 'DC_IN'),
      wire('psu', 'negative', 'base', 'GND_JACK'),
      ...probe,
    ])
    expect(volts(r, 'base', '5V')).toBeCloseTo(5, 2)
    expect(volts(r, 'base', '3V3')).toBeCloseTo(3.3, 2)
    expect(volts(r, 'esp', 'VIN')).toBeCloseTo(5, 2)
    expect(volts(r, 'esp', '3V3')).toBeCloseTo(3.3, 2)
    // every G-V-S header: V is the 5 V rail
    expect(volts(r, 'base', 'D4_V')).toBeCloseTo(5, 2)
    expect(volts(r, 'base', 'D4_G')).toBeCloseTo(0, 2)
  })

  it('the screw terminal is the same input as the DC jack', () => {
    const api = esp32OnBase()
    bench(api, 9)
    const r = solve(api.project.parts, [
      wire('psu', 'positive', 'base', 'TERM_VIN'),
      wire('psu', 'negative', 'base', 'TERM_GND'),
      ...probes(api),
    ])
    expect(volts(r, 'base', '5V')).toBeCloseTo(5, 2)
    expect(volts(r, 'esp', '3V3')).toBeCloseTo(3.3, 2)
  })

  it('a base with no input power leaves the mounted board unpowered', () => {
    const api = esp32OnBase()
    const r = solve(api.project.parts, probes(api))
    expect(volts(r, 'base', '5V')).toBeNull()
    expect(volts(r, 'esp', 'VIN')).toBeNull()
    expect(volts(r, 'esp', '3V3')).toBeNull()
    expect(volts(r, 'base', 'D4_V')).toBeNull()
    expect(r.regulators.find((x) => x.partInstanceId === 'base')?.mode).toBe('off')
  })

  it('a DevKit outside any base still powers its own pins (USB)', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'esp', partId: 'esp32_devkit_v1', name: 'ESP32' })
    const wires = load(api, 'l', ['esp', '3V3'], ['esp', 'GND_1'])
    expect(volts(solve(api.project.parts, wires), 'esp', '3V3')).toBeCloseTo(3.3, 2)
  })

  it('reports a board that does not fit', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'uno', partId: 'uno', name: 'Uno' })
    api.run('add_part', { id: 'base', partId: 'base_esp32_38', name: 'ESP32 base' })
    api.run('add_part', {
      id: 'esp',
      partId: 'esp32_devkit_v1',
      name: 'ESP32',
      mountOn: { hostId: 'uno' },
    })
    api.run('add_part', {
      id: 'nm',
      partId: 'esp8266_nodemcu',
      name: 'NodeMCU',
      mountOn: { hostId: 'base' },
    })
    const codes = checkMounts(api.project.parts, partCatalog).map(
      (p) => `${p.partIds[0]}:${p.code}`,
    )
    expect(codes).toContain('esp:mount_wrong_host')
    expect(codes).toContain('nm:mount_wrong_host')
  })

  it('refuses a second DevKit in the same sockets', () => {
    const api = esp32OnBase()
    expect(() =>
      api.run('add_part', {
        id: 'esp2',
        partId: 'esp32_devkit_v1',
        name: 'ESP32 B',
        mountOn: { hostId: 'base' },
      }),
    ).toThrow(/already holds/)
  })
})

describe('NodeMCU base (9.13)', () => {
  function nodemcuOnBase() {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'base', partId: 'base_nodemcu', name: 'NodeMCU base' })
    api.run('add_part', {
      id: 'node',
      partId: 'esp8266_nodemcu',
      name: 'NodeMCU',
      mountOn: { hostId: 'base' },
    })
    return api
  }

  it('9 V in gives both rails and the NodeMCU reads a pin from its G-V-S header', () => {
    const api = nodemcuOnBase()
    expect(api.project.parts.find((p) => p.id === 'node')!.mount?.header).toBe('nodemcu_30')
    bench(api, 9)
    const r = solve(api.project.parts, [
      wire('psu', 'positive', 'base', 'DC_IN'),
      wire('psu', 'negative', 'base', 'GND_JACK'),
      // a jumper from the 3.3 V rail to the S pin of D1
      wire('base', '3V3', 'base', 'D1'),
      ...load(api, 'l5', ['base', '5V'], ['base', 'GND_1']),
    ])
    expect(volts(r, 'node', 'VIN')).toBeCloseTo(5, 2)
    expect(volts(r, 'node', '3V3_2')).toBeCloseTo(3.3, 2)
    expect(r.getPinNet('node', 'D1')?.level).toBe('high')
    expect(volts(r, 'node', 'D1')).toBeCloseTo(3.3, 2)
  })

  it('accepts up to 24 V', () => {
    const api = nodemcuOnBase()
    bench(api, 24)
    const r = solve(api.project.parts, [
      wire('psu', 'positive', 'base', 'DC_IN'),
      wire('psu', 'negative', 'base', 'GND_JACK'),
      ...load(api, 'l5', ['base', '5V'], ['base', 'GND_1']),
    ])
    expect(volts(r, 'base', '5V')).toBeCloseTo(5, 2)
  })

  it('no input power: unpowered', () => {
    const api = nodemcuOnBase()
    const r = solve(api.project.parts, load(api, 'l5', ['base', '5V'], ['base', 'GND_1']))
    expect(volts(r, 'node', '3V3_1')).toBeNull()
    expect(volts(r, 'node', 'VIN')).toBeNull()
  })
})

describe('ESP32-CAM-MB base (9.13)', () => {
  it('is a host for the ESP32-CAM header and gives 5 V from USB', () => {
    expect(findMountOffer('base_esp32cam_mb', 'esp32cam_mb', partCatalog)).toBeDefined()
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'mb', partId: 'base_esp32cam_mb', name: 'CAM base' })
    const wires = load(api, 'l', ['mb', '5V'], ['mb', 'GND_1'])
    expect(volts(solve(api.project.parts, wires), 'mb', '5V')).toBeCloseTo(5, 2)
  })
})
