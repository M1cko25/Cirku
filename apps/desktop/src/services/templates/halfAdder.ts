import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'

/** First column (pin 1) of the two chips. A DIP-14 covers seven columns. */
const XOR = 21
const AND = 33

/** Number of the rail hole beside a column of `breadboard_830` (skill section 2). */
function rail(column: number): number {
  const slot = column - 3
  if (slot % 6 === 5) throw new Error(`template: no rail hole beside column ${column}`)
  return slot - Math.floor(slot / 6) + 1
}

/**
 * Half adder from two logic chips on one breadboard: a 74HC86 (XOR) gives the sum, a 74HC08 (AND)
 * the carry. It reads left to right: buttons A and B with their pull-down resistors, the two chips,
 * the carry and sum LEDs. The Uno is only the 5 V supply, it runs no sketch.
 *
 * Buttons and chips straddle the centre gap. The rails behind the gap carry 5 V and ground, the
 * front one ground. The unused gate inputs are tied to ground.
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
    b.part('uno-1', 'uno', 'Uno (5 V supply)', -0.0775, -0.075)
      .part('bb-1', 'breadboard_830', 'Breadboard', 0, 0)
      // Pressing a button joins its back legs (5 V) with its front legs (the input).
      .seat('btn-a', 'button_6x6', 'Button A', 'bb-1', '3', 'e5')
      .seat('btn-b', 'button_6x6', 'Button B', 'bb-1', '3', 'e13')
      // A quarter turn puts a resistor across four rows: from row a into the ground rail.
      .seat(
        'r-a',
        'resistor',
        'A pull-down 10k',
        'bb-1',
        '1',
        'a5',
        { resistance: 10000 },
        -QUARTER,
      )
      .seat(
        'r-b',
        'resistor',
        'B pull-down 10k',
        'bb-1',
        '1',
        'a13',
        { resistance: 10000 },
        -QUARTER,
      )
      .seat('u1', 'ic_74hc86', '74HC86 XOR', 'bb-1', '1A', `e${XOR}`)
      .seat('u2', 'ic_74hc08', '74HC08 AND', 'bb-1', '1A', `e${AND}`)
      // The LED resistors cross the centre gap, so each LED has the strip behind it to itself.
      .seat('r-carry', 'resistor', 'Carry 330', 'bb-1', '1', 'd46', { resistance: 330 }, QUARTER)
      .seat('led-carry', 'led_5mm', 'Carry LED', 'bb-1', 'anode', 'h46', { color: 'red' })
      .seat('r-sum', 'resistor', 'Sum 330', 'bb-1', '1', 'd52', { resistance: 330 }, QUARTER)
      .seat('led-sum', 'led_5mm', 'Sum LED', 'bb-1', 'anode', 'h52', { color: 'green' })
      .wire('uno-1.5V', 'bb-1.top_pos_1', WIRE.v5)
      .wire('uno-1.GND_1', 'bb-1.top_neg_2', WIRE.ground)
      .jumper('bb-1', 'top_neg_50', 'bottom_neg_50', WIRE.ground)

    const toRail = (hole: string, name: string, color: string) =>
      b.jumper('bb-1', hole, `${name}_${rail(Number(hole.slice(1)))}`, color)

    toRail('j5', 'top_pos', WIRE.v5)
    toRail('j13', 'top_pos', WIRE.v5)
    for (const pin1 of [XOR, AND]) {
      toRail(`j${pin1}`, 'top_pos', WIRE.v5) // VCC
      toRail(`a${pin1 + 6}`, 'bottom_neg', WIRE.ground) // GND
      // The three unused gates. 3A has no rail hole beside it, so it goes through 3B next to it.
      toRail(`a${pin1 + 3}`, 'bottom_neg', WIRE.ground) // 2A
      toRail(`a${pin1 + 4}`, 'bottom_neg', WIRE.ground) // 2B
      toRail(`j${pin1 + 1}`, 'top_neg', WIRE.ground) // 4B
      toRail(`j${pin1 + 2}`, 'top_neg', WIRE.ground) // 4A
      toRail(`j${pin1 + 4}`, 'top_neg', WIRE.ground) // 3B
      b.jumper('bb-1', `h${pin1 + 5}`, `h${pin1 + 4}`, WIRE.ground) // 3A
    }
    // Each input goes to gate 1 of the XOR and on to gate 1 of the AND, each in its own row.
    b.jumper('bb-1', 'c8', `c${XOR}`, WIRE.signal)
      .jumper('bb-1', `d${XOR}`, `d${AND}`, WIRE.signal)
      .jumper('bb-1', 'b16', `b${XOR + 1}`, WIRE.analog)
      .jumper('bb-1', `c${XOR + 1}`, `c${AND + 1}`, WIRE.analog)
      // Outputs (1Y) to the LED resistors, LED cathodes to ground.
      .jumper('bb-1', `c${AND + 2}`, 'c46', WIRE.serial)
      .jumper('bb-1', `b${XOR + 2}`, 'b52', WIRE.data)
    toRail('j45', 'top_neg', WIRE.ground)
    toRail('j51', 'top_neg', WIRE.ground)
    return b.view([0, 0, -0.01], [0.02, 0.17, 0.15]).doc
  },
}
