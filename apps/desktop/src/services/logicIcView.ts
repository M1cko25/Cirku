import type { LogicPinReading, LogicVisualState } from '@cirku/parts'
import type { PartManifest } from '@cirku/parts/types'
import { logicIcPins, logicIcSpec, SHIFT595_OUTPUTS } from '@cirku/sim-core'
import type {
  LogicBitBox,
  LogicDotState,
  LogicGateRow,
  LogicPinDrawing,
  LogicPinout,
  LogicPinRole,
} from '@/types/logicIc'

const PIN_PITCH = 24
const MARGIN_X = 18
const LEG = 9
const BODY_HEIGHT = 46
const LABEL_ROOM = 14

function roleOf(pinId: string, outputs: readonly string[]): LogicPinRole {
  if (pinId === 'VCC') return 'vcc'
  if (pinId === 'GND') return 'gnd'
  return outputs.includes(pinId) ? 'output' : 'input'
}

/** Drawing of the chip from above: notch on the left, pins 1..N/2 on the bottom row, the rest on top. */
export function buildLogicPinout(manifest: Pick<PartManifest, 'id' | 'pins'>): LogicPinout {
  const outputs = logicIcPins(manifest.id)?.outputs ?? []
  const count = manifest.pins.length
  const perRow = Math.ceil(count / 2)
  const bodyWidth = perRow * PIN_PITCH
  const bodyX = MARGIN_X
  const bodyY = LABEL_ROOM + LEG
  const pins: LogicPinDrawing[] = manifest.pins.map((pin, i) => {
    const bottom = i < perRow
    const col = bottom ? i : count - 1 - i
    return {
      pinId: pin.id,
      label: pin.label,
      number: i + 1,
      role: roleOf(pin.id, outputs),
      x: bodyX + PIN_PITCH / 2 + col * PIN_PITCH,
      side: bottom ? 'bottom' : 'top',
    }
  })
  return {
    perRow,
    width: bodyWidth + MARGIN_X * 2,
    height: bodyY + BODY_HEIGHT + LEG + LABEL_ROOM,
    bodyX,
    bodyY,
    bodyWidth,
    bodyHeight: BODY_HEIGHT,
    pins,
  }
}

/** Colour state of a pin's dot. Without a live reading every dot is `idle`. */
export function dotState(reading: LogicPinReading | undefined): LogicDotState {
  if (!reading) return 'idle'
  if (reading.problem) return 'problem'
  return reading.level
}

function formatVolts(v: number): string {
  return `${v.toFixed(2)} V`
}

/** Hover text shared by the inspector and the 3D view: "1Y: 4.98 V, HIGH". */
export function describeLogicPin(
  label: string,
  reading: LogicPinReading | undefined,
  role: LogicPinRole,
): string {
  if (!reading) return `${label}: run the simulation to see the level`
  if (reading.problem) return `${label}: output shorted to another output`
  if (reading.level === 'floating') {
    return role === 'output' ? `${label}: off (high-impedance)` : `${label}: floating`
  }
  const level = reading.level === 'high' ? 'HIGH' : 'LOW'
  return reading.volts === null
    ? `${label}: ${level}`
    : `${label}: ${formatVolts(reading.volts)}, ${level}`
}

/** Hover text for a pin of a placed chip by pin id, or null when the part is not a logic chip. */
export function describeLogicPinById(
  manifest: Pick<PartManifest, 'id' | 'pins'> | undefined,
  pinId: string,
  visual: LogicVisualState | undefined,
): string | null {
  if (!manifest || !logicIcSpec(manifest.id)) return null
  const pin = manifest.pins.find((p) => p.id === pinId)
  if (!pin) return null
  const outputs = logicIcPins(manifest.id)?.outputs ?? []
  return describeLogicPin(pin.label, visual?.pins[pinId], roleOf(pinId, outputs))
}

function bit(reading: LogicPinReading | undefined): '0' | '1' | '?' {
  if (!reading || reading.level === 'floating') return '?'
  return reading.level === 'high' ? '1' : '0'
}

/** One row per gate: "Gate 1: A=1 B=0 → Y=0". Empty for the shift register. */
export function buildGateRows(
  partId: string,
  visual: LogicVisualState | undefined,
): LogicGateRow[] {
  const spec = logicIcSpec(partId)
  if (!spec || spec.fn === 'shift595') return []
  return spec.gates.map((gate, i) => {
    const inputs = gate.inputs.map((pin) => ({
      name: pin.slice(1),
      value: bit(visual?.pins[pin]),
    }))
    const out = bit(visual?.pins[gate.output])
    const output = out === '?' ? '–' : out
    const text = `Gate ${i + 1}: ${inputs.map((x) => `${x.name}=${x.value}`).join(' ')} → Y=${output}`
    return { gate: i + 1, inputs, output, text }
  })
}

/** "No power: connect pin 14 to VCC and pin 7 to GND", or null when the chip is powered / unknown. */
export function powerNote(
  manifest: Pick<PartManifest, 'pins'> | undefined,
  visual: LogicVisualState | undefined,
): string | null {
  if (!manifest || !visual || visual.powered) return null
  const vcc = manifest.pins.findIndex((p) => p.id === 'VCC') + 1
  const gnd = manifest.pins.findIndex((p) => p.id === 'GND') + 1
  return `No power: connect pin ${vcc} to VCC and pin ${gnd} to GND`
}

/** Eight boxes QA..QH for the shift register (`shift`) or the latch, bit 0 = QA. */
export function buildBitBoxes(value: number | undefined): LogicBitBox[] {
  return SHIFT595_OUTPUTS.map((label, i) => ({
    label,
    on: value !== undefined && ((value >> i) & 1) === 1,
  }))
}

/** A chip with a shift register and latch (74HC595). */
export function hasShiftRegister(partId: string): boolean {
  return logicIcSpec(partId)?.fn === 'shift595'
}
