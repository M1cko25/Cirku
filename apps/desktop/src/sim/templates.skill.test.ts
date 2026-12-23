// @vitest-environment node
import { partCatalog } from '@cirku/parts'
import { isBreadboardPartId, KNOWN_THROUGH_HOLE_PINS } from '@cirku/parts/breadboard'
import { waterContainerAt, waterItems, type ProjectDocument } from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import { evaluateCircuitErc } from '@/services/ercService'
import { projectTemplates } from '@/services/templates'
import { WIRE } from '@/services/templates/builder'
import { getProjectBreadboardContacts } from '@/services/wireService'
import { buildTemplate } from './templateHarness'

/*
 * The starter templates are the circuits people (and AIs, skill section 3f rule 7) copy, so they
 * follow skills/cirku-circuit-builder/SKILL.md: small parts in the breadboard, wire colours by
 * voltage, modules on the supply they are rated for, nothing overlapping.
 */

const IDS = projectTemplates.map((t) => t.meta.id)

/** [minX, maxX, minZ, maxZ] of each model in metres, from the GLB bounds (pins and leads included). */
const FOOTPRINT: Readonly<Record<string, readonly [number, number, number, number]>> = {
  uno: [-0.0406, 0.0343, -0.0267, 0.0267],
  esp32_devkit_v1: [-0.0267, 0.0265, -0.0142, 0.0142],
  pi4b: [-0.0425, 0.0445, -0.028, 0.029],
  base_esp32_38: [-0.042, 0.045, -0.031, 0.031],
  base_esp32cam_mb: [-0.0238, 0.022, -0.0135, 0.0135],
  servo_sg90: [-0.0854, 0.0215, -0.0061, 0.0061],
  tt_motor: [-0.0325, 0.086, -0.0113, 0.0408],
  pump_mini: [-0.0605, 0.0206, -0.012, 0.012],
  relay_1ch: [-0.025, 0.025, -0.013, 0.013],
  dht22: [-0.0076, 0.0076, -0.0038, 0.0039],
  soil_module: [-0.016, 0.016, -0.007, 0.007],
  flame_sensor: [-0.0215, 0.0265, -0.008, 0.008],
  mq2: [-0.0215, 0.0215, -0.0105, 0.0105],
  ldr_module: [-0.016, 0.016, -0.007, 0.007],
  pir_hcsr501: [-0.016, 0.016, -0.012, 0.012],
  ultrasonic_hcsr04: [-0.0225, 0.0225, -0.0013, 0.0129],
  // The camera board without its ribbon, which runs to the Pi.
  picam_v2: [-0.0125, 0.0125, -0.012, 0.012],
  battery_9v: [-0.0672, 0.0133, -0.0088, 0.0088],
  battery_aa_2x: [-0.093, 0.029, -0.016, 0.016],
  bench_psu: [-0.131, 0.131, -0.14, 0.102],
  breadboard_170: [-0.0235, 0.0235, -0.0175, 0.0175],
  breadboard_400: [-0.0413, 0.0413, -0.0273, 0.0273],
  breadboard_830: [-0.0825, 0.0825, -0.0273, 0.0273],
  wifi_router: [-0.1049, 0.1049, -0.1012, 0.0656],
}

/** Parts whose legs only make sense in a breadboard: everything seatable but boards and breakouts. */
const isThroughHole = (partId: string) =>
  partId in KNOWN_THROUGH_HOLE_PINS && !isBreadboardPartId(partId)

function boxes(doc: ProjectDocument) {
  const items = waterItems(doc.environment.water)
  const containers = items.map((i) => {
    const halfX = i.kind === 'tap' ? 0.04 : i.widthM / 2
    const halfZ = i.kind === 'tank' && i.shape === 'box' ? i.depthM / 2 : halfX
    const [x, , z] = i.position
    return { id: i.id, minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ }
  })
  const onTable = doc.parts
    // What stands in a tank or a pot is meant to be there.
    .filter((p) => !waterContainerAt(items, p.transform.position))
    .filter((p) => (!p.mount || p.mount.ribbon) && !isThroughHole(p.partId))
    .map((p) => {
      const fp = FOOTPRINT[p.partId]
      if (!fp) throw new Error(`add the footprint of ${p.partId}`)
      const [, qy, , qw] = p.transform.rotation
      // Tilted camera boards keep their flat box; everything else only turns about Y.
      const yaw = 2 * Math.atan2(qy, qw)
      const [x, , z] = p.transform.position
      const xs: number[] = []
      const zs: number[] = []
      for (const cx of [fp[0], fp[1]]) {
        for (const cz of [fp[2], fp[3]]) {
          xs.push(x + cx * Math.cos(yaw) + cz * Math.sin(yaw))
          zs.push(z - cx * Math.sin(yaw) + cz * Math.cos(yaw))
        }
      }
      return {
        id: p.id,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      }
    })
  return [...onTable, ...containers]
}

describe('starter templates follow the circuit-building skill', () => {
  it.each(IDS)('%s: every small part sits in the breadboard with all its legs', (id) => {
    const doc = buildTemplate(id)
    const contacts = getProjectBreadboardContacts(doc.parts)
    for (const p of doc.parts.filter((x) => isThroughHole(x.partId))) {
      const seated = contacts.filter((c) => c.from.partInstanceId === p.id)
      expect(seated.map((c) => c.from.pinId).sort(), p.id).toEqual(
        KNOWN_THROUGH_HOLE_PINS[p.partId]!.map((l) => l.pinId).sort(),
      )
      // ... and no wire on a leg: the housing would hide the part.
      expect(
        doc.wires.some((w) => [w.from, w.to].some((e) => e.partInstanceId === p.id)),
        p.id,
      ).toBe(false)
    }
  })

  it.each(IDS)('%s: ground wires, and only those, are black', (id) => {
    const doc = buildTemplate(id)
    const { result } = evaluateCircuitErc(doc.parts, doc.wires)
    for (const w of doc.wires) {
      const net = result.getPinNet(w.from.partInstanceId, w.from.pinId)!
      // The minus of a battery-fed load is ground too, but only the battery's own pin says so.
      const ground = net.pins.some((ref) => {
        const part = doc.parts.find((p) => p.id === ref.partInstanceId)!
        const pin = partCatalog.get(part.partId)?.pins.find((x) => x.id === ref.pinId)
        return pin?.type === 'gnd'
      })
      expect(w.color === WIRE.ground, `${w.from.pinId} to ${w.to.pinId}`).toBe(ground)
    }
  })

  it.each(IDS)('%s: 3.3 V, 5 V and higher supplies have their own colour', (id) => {
    const doc = buildTemplate(id)
    const { result } = evaluateCircuitErc(doc.parts, doc.wires)
    const supplies: readonly string[] = [WIRE.v3, WIRE.v5, WIRE.v12]
    for (const w of doc.wires) {
      if (!supplies.includes(w.color)) continue
      const volts = result.getPinNet(w.from.partInstanceId, w.from.pinId)!.voltage
      if (volts === null) continue // behind an open relay contact
      const expected = volts > 5.5 ? WIRE.v12 : volts > 4 ? WIRE.v5 : WIRE.v3
      expect(w.color, `${w.from.pinId} to ${w.to.pinId} at ${volts} V`).toBe(expected)
    }
  })

  it.each(IDS)('%s: 5 V-only modules get 5 V', (id) => {
    const doc = buildTemplate(id)
    const { result } = evaluateCircuitErc(doc.parts, doc.wires)
    const only5V = ['relay_1ch', 'pir_hcsr501', 'ultrasonic_hcsr04', 'servo_sg90']
    for (const p of doc.parts.filter((x) => only5V.includes(x.partId))) {
      expect(result.getPinNet(p.id, 'VCC')?.voltage, p.id).toBeCloseTo(5, 1)
    }
  })

  it.each(IDS)('%s: no two parts overlap on the table', (id) => {
    const all = boxes(buildTemplate(id))
    const gap = 0.002 // 2 mm of air between neighbours
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        const overlap =
          a.minX < b.maxX + gap &&
          b.minX < a.maxX + gap &&
          a.minZ < b.maxZ + gap &&
          b.minZ < a.maxZ + gap
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false)
      }
    })
  })
})
