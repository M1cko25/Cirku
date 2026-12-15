import { describe, expect, it } from 'vitest'
import { createEmptyProject, projectSchema, type ProjectDocument } from '@cirku/project-format'
import type { PartManifest } from '@cirku/parts/types'
import {
  SimScheduler,
  solveCircuit,
  type NetLevel,
  type PinDriveInput,
  type PinDriverMode,
  type SimEvent,
} from '@cirku/sim-core'
import unoJson from '../../parts/src/boards/uno/part.json'
import led5mmJson from '../../parts/src/basic/led_5mm/part.json'
import resistorJson from '../../parts/src/basic/resistor/part.json'
import bb400Json from '../../parts/src/prototyping/breadboard_400/part.json'
import { AvrEmulator, BLINK_ATMEGA328P_HEX, createAvrSimDevice } from './index'

const CATALOG: ReadonlyMap<string, PartManifest> = new Map<string, PartManifest>(
  [unoJson, led5mmJson, resistorJson, bb400Json].map((m) => [m.id, m as PartManifest]),
)

interface LedTransition {
  readonly timeNs: bigint
  readonly netLevel: NetLevel
  readonly lit: boolean
  readonly currentMa: number
}

function buildBlinkProject(): ProjectDocument {
  const project = createEmptyProject({
    id: 'proj-blink-e2e',
    name: 'Uno Blink LED E2E',
    now: '2026-12-15T00:00:00.000Z',
  })

  project.parts.push(
    {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno R3',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: {},
    },
    {
      id: 'bb-1',
      partId: 'breadboard_400',
      name: 'Breadboard 400',
      transform: { position: [0.1, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: {},
    },
    {
      id: 'r-1',
      partId: 'resistor',
      name: 'R1 220Ω',
      transform: { position: [0.1, 0.01, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: { resistance: 220 },
      pinLabels: {},
    },
    {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.11, 0.01, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: { color: 'red', forward_voltage: 2.0, max_current_ma: 20 },
      pinLabels: {},
    },
  )

  project.devices.push({
    id: 'dev-uno-1',
    partInstanceId: 'uno-1',
    language: 'arduino',
    mainFile: 'uno-1/main.ino',
  })

  // Uno D13 -> breadboard row a5..e5 -> 220 ohm resistor -> row f5..j5 -> LED anode
  // LED cathode -> breadboard bottom_neg rail -> Uno GND_1
  project.wires.push(
    {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: 'a5' },
      color: '#ef4444',
      bends: [],
    },
    {
      id: 'w2',
      from: { partInstanceId: 'bb-1', pinId: 'e5' },
      to: { partInstanceId: 'r-1', pinId: '1' },
      color: '#ef4444',
      bends: [],
    },
    {
      id: 'w3',
      from: { partInstanceId: 'r-1', pinId: '2' },
      to: { partInstanceId: 'bb-1', pinId: 'f5' },
      color: '#f97316',
      bends: [],
    },
    {
      id: 'w4',
      from: { partInstanceId: 'bb-1', pinId: 'j5' },
      to: { partInstanceId: 'led-1', pinId: 'anode' },
      color: '#f97316',
      bends: [],
    },
    {
      id: 'w5',
      from: { partInstanceId: 'led-1', pinId: 'cathode' },
      to: { partInstanceId: 'bb-1', pinId: 'bottom_neg_1' },
      color: '#18181b',
      bends: [],
    },
    {
      id: 'w6',
      from: { partInstanceId: 'bb-1', pinId: 'bottom_neg_25' },
      to: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      color: '#18181b',
      bends: [],
    },
  )

  return projectSchema.parse(project)
}

function runBlinkLedSimulation(seed: number): {
  events: readonly SimEvent[]
  transitions: readonly LedTransition[]
  diagnosticCount: number
} {
  const project = buildBlinkProject()
  const scheduler = new SimScheduler({ seed, sliceNs: 1_000_000n })
  const emulator = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
  emulator.loadHex(BLINK_ATMEGA328P_HEX)

  const pinModes = new Map<string, PinDriverMode>()
  let circuitDirty = true
  let diagnosticCount = 0
  let lastLit: boolean | null = null
  let lastNetLevel: NetLevel | null = null
  const transitions: LedTransition[] = []

  scheduler.bus.on('pin:change', (ev) => {
    if (ev.deviceId === 'uno-1') {
      pinModes.set(ev.pinId, ev.mode)
      circuitDirty = true
    }
  })

  scheduler.registerDevice(createAvrSimDevice(emulator))
  scheduler.registerAfterSliceHook({
    id: 'circuit-solver',
    onAfterSlice(ctx) {
      if (!circuitDirty) return
      circuitDirty = false

      const pinDrivers: PinDriveInput[] = []
      for (const [pinId, mode] of pinModes) {
        pinDrivers.push({ partInstanceId: 'uno-1', pinId, mode })
      }

      const solved = solveCircuit({
        parts: project.parts,
        wires: project.wires,
        catalog: CATALOG,
        pinDrivers,
      })

      diagnosticCount += solved.diagnostics.length

      const d13Net = solved.getPinNet('uno-1', 'D13')
      const led = solved.leds.find((l) => l.partInstanceId === 'led-1')
      if (!d13Net || !led) return

      if (led.lit !== lastLit || d13Net.level !== lastNetLevel) {
        lastLit = led.lit
        lastNetLevel = d13Net.level
        transitions.push({
          timeNs: ctx.endNs,
          netLevel: d13Net.level,
          lit: led.lit,
          currentMa: led.currentMa,
        })
      }
    },
  })

  // Run 2.1 seconds of virtual time in 1 ms slices (2,100 slices)
  scheduler.runForSync(2_100_000_000n)

  return {
    events: [...scheduler.bus.getLog()],
    transitions,
    diagnosticCount,
  }
}

describe('Phase 2 headless end-to-end integration: Blink HEX + scheduler + net solver', () => {
  it(
    'toggles the LED net and LED lit state at ~1 Hz with Ohm-law current and deterministic event log',
    () => {
    const runA = runBlinkLedSimulation(42)
    const runB = runBlinkLedSimulation(42)

    expect(runA.diagnosticCount).toBe(0)

    // Exact determinism across independent runs with the same seed
    expect(runA.events).toEqual(runB.events)
    expect(runA.transitions).toEqual(runB.transitions)

    // Transitions alternate ON (~13.64 mA, net high) and OFF (0 mA, net low) every ~500 ms
    const litTransitions = runA.transitions.filter((t) => t.lit)
    const offTransitions = runA.transitions.filter((t) => !t.lit)

    expect(litTransitions.length).toBeGreaterThanOrEqual(3)
    expect(offTransitions.length).toBeGreaterThanOrEqual(2)

    for (const t of litTransitions) {
      expect(t.netLevel).toBe('high')
      expect(t.currentMa).toBeCloseTo(((5 - 2) / 220) * 1000, 3)
    }
    for (const t of offTransitions) {
      expect(t.netLevel).toBe('low')
      expect(t.currentMa).toBe(0)
    }

    // Verify ~1 Hz full period (within 1% of 1000 ms) and ~500 ms half-period
    const periodMs = Number(litTransitions[1]!.timeNs - litTransitions[0]!.timeNs) / 1_000_000
    expect(periodMs).toBeGreaterThan(990)
    expect(periodMs).toBeLessThan(1010)

    const halfPeriodMs = Number(offTransitions[0]!.timeNs - litTransitions[0]!.timeNs) / 1_000_000
    expect(halfPeriodMs).toBeGreaterThan(495)
    expect(halfPeriodMs).toBeLessThan(505)
    },
    20_000,
  )
})
