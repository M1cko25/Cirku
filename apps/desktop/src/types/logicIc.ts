/** View types of the logic IC inspector (Phase 9 UI v1, section A). */

/** Role of a pin on a logic chip, for the colour of its label. */
export type LogicPinRole = 'input' | 'output' | 'vcc' | 'gnd'

/** Dot state: HIGH green, LOW grey, floating hollow orange, problem red; `idle` = no live reading. */
export type LogicDotState = 'high' | 'low' | 'floating' | 'problem' | 'idle'

/** One pin of the chip drawing. */
export interface LogicPinDrawing {
  readonly pinId: string
  readonly label: string
  /** Physical pin number (1 = by the notch). */
  readonly number: number
  readonly role: LogicPinRole
  /** Centre of the pin in drawing units. */
  readonly x: number
  readonly side: 'top' | 'bottom'
}

/** Geometry of the chip drawing: notch on the left, pins 1..N/2 along the bottom, the rest on top. */
export interface LogicPinout {
  readonly perRow: number
  readonly width: number
  readonly height: number
  readonly bodyX: number
  readonly bodyY: number
  readonly bodyWidth: number
  readonly bodyHeight: number
  readonly pins: readonly LogicPinDrawing[]
}

/** One row of the gate table: "Gate 1: A=1 B=0 → Y=0". */
export interface LogicGateRow {
  readonly gate: number
  readonly inputs: readonly { readonly name: string; readonly value: '0' | '1' | '?' }[]
  readonly output: '0' | '1' | '–'
  readonly text: string
}

/** One box of the 74HC595 shift register or latch strip. */
export interface LogicBitBox {
  readonly label: string
  readonly on: boolean
}
