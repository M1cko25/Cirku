import {
  BREADBOARD_HOLE_TOP_Y,
  computeBreadboardContacts,
  snapPartToBreadboards,
} from '@cirku/parts/breadboard'
import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'

/**
 * Half adder from two logic chips on a breadboard: a 74HC86 (XOR) gives the sum, a 74HC08 (AND) the
 * carry. Two buttons are the inputs A and B (pull-down resistors), two LEDs show sum and carry. The
 * Uno is only the 5 V supply, it runs no sketch. The chips are seated across the centre gap; every
 * other part is wired to a hole of the strip it needs, so nothing shares a hole. The unused gate
 * inputs are tied to ground.
 */
export const halfAdderTemplate: ProjectTemplate = {
  meta: {
    id: 'half-adder',
    name: 'Half adder (74HC86 + 74HC08)',
    description: 'Two logic chips add two bits: press A and B and watch the sum and carry LEDs.',
    boards: ['Arduino Uno (power)', '74HC86', '74HC08'],
    pictureParts: ['ic_74hc86', 'ic_74hc08', 'breadboard_400'],
  },
  build(options) {
    const b = new TemplateBuilder('Half adder', options)
    b.part('uno-1', 'uno', 'Uno (5 V supply)', 0, -0.1)
      .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
      .part('btn-a', 'button_6x6', 'Button A', -0.06, 0.075)
      .part('btn-b', 'button_6x6', 'Button B', -0.02, 0.075)
      .part('r-a', 'resistor', 'A pull-down 10k', -0.06, 0.1, { resistance: 10000 })
      .part('r-b', 'resistor', 'B pull-down 10k', -0.02, 0.1, { resistance: 10000 })
      .part('r-sum', 'resistor', 'Sum 330', 0.03, 0.1, { resistance: 330 })
      .part('r-carry', 'resistor', 'Carry 330', 0.07, 0.1, { resistance: 330 })
      .part('led-sum', 'led_5mm', 'Sum LED', 0.03, 0.13, { color: 'green' })
      .part('led-carry', 'led_5mm', 'Carry LED', 0.07, 0.13, { color: 'red' })

    // Seat the chips across the centre gap: U1 (XOR) around column 6, U2 (AND) around column 17.
    const bb = {
      id: 'bb-1',
      partId: 'breadboard_400',
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    }
    const colX = (c: number) => (c - 1 - 14.5) * 0.00254
    for (const [id, partId, name, centreCol] of [
      ['u1', 'ic_74hc86', '74HC86 XOR', 6],
      ['u2', 'ic_74hc08', '74HC08 AND', 17],
    ] as const) {
      const match = snapPartToBreadboards({
        partId,
        worldPosition: [colX(centreCol), BREADBOARD_HOLE_TOP_Y, 0],
        yawRad: 0,
        breadboards: [bb],
      })
      if (!match) throw new Error(`template: ${partId} did not snap onto the breadboard`)
      b.part(
        id,
        partId,
        name,
        match.snappedPosition[0],
        match.snappedPosition[2],
        {},
        0,
        match.snappedPosition[1],
      )
    }
    const contacts = computeBreadboardContacts(
      b.doc.parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    )
    const holeOf = (partId: string, pinId: string): string => {
      const c = contacts.find((x) => x.from.partInstanceId === partId && x.from.pinId === pinId)
      if (!c) throw new Error(`template: ${partId}.${pinId} is not in a breadboard hole`)
      return c.to.pinId
    }
    // A free hole in the same strip as a chip pin (rows a-e or f-j of its column), k-th from the chip.
    const mate = (hole: string, k: number): string => {
      const col = hole.slice(1)
      return hole[0]! <= 'e' ? `${'abcd'[k]}${col}` : `${'jihg'[k]}${col}`
    }

    // Power: the Uno's 5 V and GND on the first rail holes, each chip and each input network on its own.
    b.wire('uno-1.5V', 'bb-1.bottom_pos_1', WIRE.power).wire(
      'uno-1.GND_1',
      'bb-1.bottom_neg_1',
      WIRE.ground,
    )
    let rail = 2
    for (const u of ['u1', 'u2']) {
      b.wire(`bb-1.bottom_pos_${rail}`, `bb-1.${mate(holeOf(u, 'VCC'), 0)}`, WIRE.power)
      b.wire(`bb-1.bottom_neg_${rail}`, `bb-1.${mate(holeOf(u, 'GND'), 0)}`, WIRE.ground)
      rail++
    }
    // The three unused gates of each chip: their inputs go to ground (a floating CMOS input is a Problem).
    for (const u of ['u1', 'u2']) {
      for (const pin of ['2A', '2B', '3A', '3B', '4A', '4B']) {
        b.wire(`bb-1.${mate(holeOf(u, pin), 0)}`, `bb-1.bottom_neg_${rail++}`, WIRE.ground)
      }
    }
    // Inputs: A and B each feed gate 1 of both chips (same strip), a button to 5 V and a pull-down to ground.
    for (const [btn, res, pin] of [
      ['btn-a', 'r-a', '1A'],
      ['btn-b', 'r-b', '1B'],
    ] as const) {
      const s1 = holeOf('u1', pin)
      const s2 = holeOf('u2', pin)
      b.wire(`bb-1.${mate(s1, 0)}`, `bb-1.${mate(s2, 0)}`, WIRE.signal)
      b.wire(`${btn}.1`, `bb-1.bottom_pos_${rail}`, WIRE.power)
      b.wire(`${btn}.3`, `bb-1.${mate(s1, 1)}`, WIRE.data)
      b.wire(`${res}.1`, `bb-1.${mate(s1, 2)}`, WIRE.data)
      b.wire(`${res}.2`, `bb-1.bottom_neg_${rail}`, WIRE.ground)
      rail++
    }
    // Outputs: sum from the XOR, carry from the AND, each through a resistor to an LED.
    for (const [u, res, led] of [
      ['u1', 'r-sum', 'led-sum'],
      ['u2', 'r-carry', 'led-carry'],
    ] as const) {
      b.wire(`bb-1.${mate(holeOf(u, '1Y'), 0)}`, `${res}.1`, WIRE.signal)
      b.wire(`${res}.2`, `${led}.anode`, WIRE.signal)
      b.wire(`${led}.cathode`, `bb-1.bottom_neg_${rail}`, WIRE.ground)
      rail++
    }
    return b.doc
  },
}
