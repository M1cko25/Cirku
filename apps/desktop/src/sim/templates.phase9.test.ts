// @vitest-environment node
import { partCatalog, isValidPartPin } from '@cirku/parts'
import { checkMounts, findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import type {
  LcdVisualState,
  MotorVisualState,
  RelayVisualState,
  ServoVisualState,
} from '@cirku/parts/sdk'
import { lcdRowsText } from '@cirku/parts/behaviours'
import { parseProject, serializeProject } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { evaluateCircuitErc } from '@/services/ercService'
import { projectTemplates } from '@/services/templates'
import { buildOccupancyProblems } from '@/services/wireService'
import type { TemplateId } from '@/types/templates'
import {
  buildTemplate,
  disposeTemplateRuns,
  startTemplate,
  templateConfig,
} from './templateHarness'

/*
 * Step 9.16 starter templates, headless. Every template builds a valid project (right parts, real
 * pins, mounts that fit, no Problems; layout and wiring rules are in templates.skill.test.ts). One sim test per template proves what it
 * says: here sensor shield + servo, LCD keypad menu, motor shield car and the pump half of the ESP32
 * base; the Ethernet page, ESP32 base servo, Sense HAT, ESP32-CAM, Pi OpenCV and the half adder are
 * run in phase9.exitGate.test.ts (the Phase 9 exit gate).
 */

const PHASE9_IDS: TemplateId[] = [
  'sensor-shield-servo',
  'lcd-keypad-menu',
  'motor-shield-car',
  'ethernet-dht-server',
  'esp32-base-pump',
  'sense-hat-weather',
  'esp32-cam-stream',
  'pi-camera-motion',
  'half-adder',
]

afterEach(disposeTemplateRuns)

describe('Phase 9 templates: structure (9.16)', () => {
  it('lists the nine new starter templates after the four of Phase 7', () => {
    expect(projectTemplates.slice(4).map((t) => t.meta.id)).toEqual(PHASE9_IDS)
    for (const t of projectTemplates.slice(4)) {
      expect(t.meta.name.length, t.meta.id).toBeGreaterThan(3)
      expect(t.meta.description.length, t.meta.id).toBeGreaterThan(10)
      for (const partId of t.meta.pictureParts) expect(partCatalog.has(partId), partId).toBe(true)
      // generic names, no logos (ADR-004)
      expect(`${t.meta.name} ${t.meta.description} ${t.meta.boards.join(' ')}`).not.toMatch(
        /arduino\.cc|raspberry pi trading|espressif/i,
      )
    }
  })

  it.each(PHASE9_IDS)(
    '%s: a valid project with real parts and pins, boards with firmware',
    (id) => {
      const doc = buildTemplate(id)
      expect(parseProject(serializeProject(doc)).ok).toBe(true)
      for (const p of doc.parts) expect(partCatalog.has(p.partId), p.partId).toBe(true)
      for (const w of doc.wires) {
        for (const end of [w.from, w.to]) {
          const p = doc.parts.find((x) => x.id === end.partInstanceId)
          expect(p, `${id}: ${end.partInstanceId}`).toBeDefined()
          const m = partCatalog.get(p!.partId)!
          expect(isValidPartPin(m, end.pinId), `${id}: ${p!.partId}.${end.pinId}`).toBe(true)
        }
      }
      for (const d of doc.devices) {
        expect(doc.files.some((f) => f.path === d.mainFile)).toBe(true)
        expect(doc.parts.some((p) => p.id === d.partInstanceId)).toBe(true)
      }
    },
  )

  it.each(PHASE9_IDS)('%s: every mounted board really fits its host header', (id) => {
    const doc = buildTemplate(id)
    expect(checkMounts(doc.parts, partCatalog)).toEqual([])
    for (const p of doc.parts.filter((x) => x.mount && !x.mount.ribbon)) {
      const host = doc.parts.find((x) => x.id === p.mount!.hostId)!
      const offer = findMountOffer(host.partId, p.mount!.header, partCatalog)!
      // seated exactly where `mountedTransform` puts it, so it looks seated in 3D
      expect(p.transform.position, p.id).toEqual(mountedTransform(host, offer).position)
      expect(p.transform.rotation, p.id).toEqual(host.transform.rotation)
    }
  })

  it('the shield templates stack the boards they say they do', () => {
    const eth = buildTemplate('ethernet-dht-server')
    expect(eth.parts.filter((p) => p.mount).map((p) => [p.partId, p.mount!.hostId])).toEqual([
      ['shield_ethernet', 'uno-1'],
      ['shield_sensor_v5', 'eth-1'],
    ])
    const base = buildTemplate('esp32-base-pump')
    expect(base.parts.find((p) => p.id === 'esp-1')!.mount).toEqual({
      hostId: 'base-1',
      header: 'esp32_devkit_30',
    })
    const pi = buildTemplate('pi-camera-motion')
    expect(pi.parts.find((p) => p.id === 'cam-1')!.mount).toEqual({
      hostId: 'pi-1',
      header: 'pi_csi',
      ribbon: true,
    })
  })

  it.each(PHASE9_IDS)('%s: opens with no Problems and one wire end per pin', (id) => {
    const doc = buildTemplate(id)
    expect(evaluateCircuitErc(doc.parts, doc.wires).problems.map((p) => p.message)).toEqual([])
    expect(buildOccupancyProblems(doc).map((p) => p.message)).toEqual([])
  })

  it('the camera templates face the room: lens along +Z, standing on the edge', () => {
    for (const [id, camId] of [
      ['esp32-cam-stream', 'cam-1'],
      ['pi-camera-motion', 'cam-1'],
    ] as const) {
      const doc = buildTemplate(id)
      const cam = doc.parts.find((p) => p.id === camId)!
      const [x, y, z, w] = cam.transform.rotation
      // the lens points along the board's +Y: the second column of the rotation matrix must be +Z
      const ly = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]
      expect(ly[2], id).toBeCloseTo(1, 5)
      expect(Math.abs(ly[1]!), id).toBeLessThan(1e-6)
      expect(doc.environment.people?.length, id).toBe(1)
    }
  })
})

describe('sensor shield + servo (9.16 template 1)', () => {
  it('the servo on the D9 header sweeps the full range', async () => {
    const doc = buildTemplate('sensor-shield-servo')
    const run = await startTemplate(templateConfig(doc, { 'uno-1': 'sensor-shield-servo-uno.hex' }))
    const angles: number[] = []
    run.step(4000, (r) =>
      angles.push(r.visual<ServoVisualState>('servo-1')?.angleDeg ?? Number.NaN),
    )
    expect(Math.min(...angles)).toBeLessThan(15)
    expect(Math.max(...angles)).toBeGreaterThan(165)
    expect(run.serial('uno-1')).toContain('angle 90')
  }, 120_000)
})

describe('LCD keypad menu (9.16 template 2)', () => {
  it('UP and DOWN move through the menu and SELECT switches the item', async () => {
    const doc = buildTemplate('lcd-keypad-menu')
    const run = await startTemplate(templateConfig(doc, { 'uno-1': 'lcd-menu-uno.hex' }))
    const screen = () => lcdRowsText(run.visual<LcdVisualState>('lcd-1')!)
    const press = (key: string) => {
      run.core.setKeypadKeyPressed('lcd-1', key, true)
      run.step(300)
      run.core.setKeypadKeyPressed('lcd-1', key, false)
      run.step(300)
    }
    run.step(500)
    expect(screen()[0]).toContain('> Lamp: OFF')
    press('DOWN')
    expect(screen()[0]).toContain('> Fan: OFF')
    press('SELECT')
    expect(screen()[0]).toContain('> Fan: ON')
    press('DOWN')
    expect(screen()[0]).toContain('> Alarm: OFF')
    press('DOWN') // wraps round
    expect(screen()[0]).toContain('> Lamp: OFF')
    press('UP') // and back
    expect(screen()[0]).toContain('> Alarm: OFF')
    press('UP')
    expect(screen()[0]).toContain('> Fan: ON') // the switch kept its state

    // The shield's RST key resets the Uno: the sketch starts again, so the menu is back on Lamp and every item is off.
    press('RST')
    run.step(300)
    expect(screen()[0]).toContain('> Lamp: OFF')
    press('DOWN')
    expect(screen()[0]).toContain('> Fan: OFF')
  }, 120_000)
})

describe('motor shield car (9.16 template 3)', () => {
  it('both TT motors drive forward, then turn against each other, then stop', async () => {
    const doc = buildTemplate('motor-shield-car')
    const run = await startTemplate(templateConfig(doc, { 'uno-1': 'motor-car-uno.hex' }))
    let forward = false
    let turn = false
    let stopped = false
    run.step(5000, (r) => {
      const l = r.visual<MotorVisualState>('motor-left')?.speed ?? 0
      const rt = r.visual<MotorVisualState>('motor-right')?.speed ?? 0
      if (l > 0.3 && rt > 0.3) forward = true
      if (l > 0.3 && rt < -0.3) turn = true
      if (Math.abs(l) < 0.02 && Math.abs(rt) < 0.02 && forward && turn) stopped = true
    })
    expect(forward).toBe(true)
    expect(turn).toBe(true)
    expect(stopped).toBe(true)
    expect(run.serial('uno-1')).toContain('forward')
    expect(run.serial('uno-1')).toContain('turn right')
  }, 120_000)

  it('without the motor battery the shield stays dead', async () => {
    const doc = buildTemplate('motor-shield-car')
    doc.wires = doc.wires.filter((w) => w.from.partInstanceId !== 'battery-1')
    const run = await startTemplate(templateConfig(doc, { 'uno-1': 'motor-car-uno.hex' }))
    let fastest = 0
    run.step(2500, (r) => {
      fastest = Math.max(fastest, Math.abs(r.visual<MotorVisualState>('motor-left')?.speed ?? 0))
    })
    expect(fastest).toBeLessThan(0.02)
  }, 120_000)
})

describe('ESP32 base: pump and servo (9.16 template 5)', () => {
  it('the relay switches the 5 V pump on and off while the servo sweeps', async () => {
    const doc = buildTemplate('esp32-base-pump')
    const run = await startTemplate(templateConfig(doc, { 'esp-1': 'esp32-pump-servo.wasm' }))
    const relay: boolean[] = []
    const volts: number[] = []
    const speed: number[] = []
    const angles: number[] = []
    run.step(7000, (r) => {
      relay.push(r.visual<RelayVisualState>('relay-1')?.energized ?? false)
      volts.push(r.visual<MotorVisualState>('pump-1')?.volts ?? 0)
      speed.push(Math.abs(r.visual<MotorVisualState>('pump-1')?.speed ?? 0))
      angles.push(r.visual<ServoVisualState>('servo-1')?.angleDeg ?? Number.NaN)
    })
    expect(relay.some(Boolean)).toBe(true)
    expect(relay.some((e) => !e)).toBe(true)
    // the pump gets the base's 5 V exactly while the relay is closed (a slice of settling after each change)
    relay.forEach((on, i) => {
      if (relay[i - 2] !== on || relay[i + 2] !== on) return
      if (on) expect(volts[i], `t=${i * 50} ms`).toBeGreaterThan(4.5)
      else expect(volts[i], `t=${i * 50} ms`).toBeLessThan(0.5)
    })
    expect(Math.max(...speed)).toBeGreaterThan(0.9) // it spins up...
    expect(speed[Math.round(5200 / 50)]).toBeLessThan(0.02) // ...and has coasted to a stop by 5.2 s
    expect(Math.min(...angles)).toBeLessThan(25)
    expect(Math.max(...angles)).toBeGreaterThan(155)
    expect(run.serial('esp-1')).toContain('pump ON')
    expect(run.serial('esp-1')).toContain('pump OFF')
  }, 120_000)
})
