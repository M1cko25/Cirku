/**
 * Female header sockets of the boards (7.12, ADR-080). Each socket is named after the board pin it
 * carries, so a male leg pushed into socket `D13` touches the Uno's `D13` pin directly. Positions
 * are board-local metres taken from the `pin_*` nodes of the board models (the top of each
 * socket); ICSP pins are male and are left out. Pure data: used for snapping, net solving and
 * occupancy, also headless.
 */

export interface SocketHole {
  readonly holeId: string
  readonly x: number
  readonly z: number
}

/** Top of the female headers above the board origin (8.5 mm header on a 1.6 mm board). */
export const SOCKET_HEADER_TOP_Y = 0.0101

const BASE_SOCKETS: Readonly<Record<string, readonly SocketHole[]>> = {
  uno: [
    { holeId: '3V3', x: 0.00127, z: 0.02413 },
    { holeId: '5V', x: 0.00381, z: 0.02413 },
    { holeId: 'A0', x: 0.01651, z: 0.02413 },
    { holeId: 'A1', x: 0.01905, z: 0.02413 },
    { holeId: 'A2', x: 0.02159, z: 0.02413 },
    { holeId: 'A3', x: 0.02413, z: 0.02413 },
    { holeId: 'A4', x: 0.02667, z: 0.02413 },
    { holeId: 'A5', x: 0.02921, z: 0.02413 },
    { holeId: 'AREF', x: -0.010414, z: -0.02413 },
    { holeId: 'D0', x: 0.02921, z: -0.02413 },
    { holeId: 'D1', x: 0.02667, z: -0.02413 },
    { holeId: 'D2', x: 0.02413, z: -0.02413 },
    { holeId: 'D3', x: 0.02159, z: -0.02413 },
    { holeId: 'D4', x: 0.01905, z: -0.02413 },
    { holeId: 'D5', x: 0.01651, z: -0.02413 },
    { holeId: 'D6', x: 0.01397, z: -0.02413 },
    { holeId: 'D7', x: 0.01143, z: -0.02413 },
    { holeId: 'D8', x: 0.007366, z: -0.02413 },
    { holeId: 'D9', x: 0.004826, z: -0.02413 },
    { holeId: 'D10', x: 0.002286, z: -0.02413 },
    { holeId: 'D11', x: -0.000254, z: -0.02413 },
    { holeId: 'D12', x: -0.002794, z: -0.02413 },
    { holeId: 'D13', x: -0.005334, z: -0.02413 },
    { holeId: 'GND_1', x: 0.00635, z: 0.02413 },
    { holeId: 'GND_2', x: 0.00889, z: 0.02413 },
    { holeId: 'GND_3', x: -0.007874, z: -0.02413 },
    { holeId: 'IOREF', x: -0.00381, z: 0.02413 },
    { holeId: 'NC', x: -0.00635, z: 0.02413 },
    { holeId: 'RESET', x: -0.00127, z: 0.02413 },
    { holeId: 'SCL', x: -0.015494, z: -0.02413 },
    { holeId: 'SDA', x: -0.012954, z: -0.02413 },
    { holeId: 'VIN', x: 0.01143, z: 0.02413 },
  ],
  mega2560: [
    { holeId: '3V3', x: -0.01524, z: 0.02413 },
    { holeId: '5V', x: -0.0127, z: 0.02413 },
    { holeId: '5V_2', x: 0.04572, z: -0.02286 },
    { holeId: '5V_3', x: 0.04826, z: -0.02286 },
    { holeId: 'A0', x: 0, z: 0.02413 },
    { holeId: 'A1', x: 0.00254, z: 0.02413 },
    { holeId: 'A2', x: 0.00508, z: 0.02413 },
    { holeId: 'A3', x: 0.00762, z: 0.02413 },
    { holeId: 'A4', x: 0.01016, z: 0.02413 },
    { holeId: 'A5', x: 0.0127, z: 0.02413 },
    { holeId: 'A6', x: 0.01524, z: 0.02413 },
    { holeId: 'A7', x: 0.01778, z: 0.02413 },
    { holeId: 'A8', x: 0.02286, z: 0.02413 },
    { holeId: 'A9', x: 0.0254, z: 0.02413 },
    { holeId: 'A10', x: 0.02794, z: 0.02413 },
    { holeId: 'A11', x: 0.03048, z: 0.02413 },
    { holeId: 'A12', x: 0.03302, z: 0.02413 },
    { holeId: 'A13', x: 0.03556, z: 0.02413 },
    { holeId: 'A14', x: 0.0381, z: 0.02413 },
    { holeId: 'A15', x: 0.04064, z: 0.02413 },
    { holeId: 'AREF', x: -0.026924, z: -0.02413 },
    { holeId: 'D0', x: 0.0127, z: -0.02413 },
    { holeId: 'D1', x: 0.01016, z: -0.02413 },
    { holeId: 'D2', x: 0.00762, z: -0.02413 },
    { holeId: 'D3', x: 0.00508, z: -0.02413 },
    { holeId: 'D4', x: 0.00254, z: -0.02413 },
    { holeId: 'D5', x: 0, z: -0.02413 },
    { holeId: 'D6', x: -0.00254, z: -0.02413 },
    { holeId: 'D7', x: -0.00508, z: -0.02413 },
    { holeId: 'D8', x: -0.009144, z: -0.02413 },
    { holeId: 'D9', x: -0.011684, z: -0.02413 },
    { holeId: 'D10', x: -0.014224, z: -0.02413 },
    { holeId: 'D11', x: -0.016764, z: -0.02413 },
    { holeId: 'D12', x: -0.019304, z: -0.02413 },
    { holeId: 'D13', x: -0.021844, z: -0.02413 },
    { holeId: 'D14', x: 0.01524, z: -0.02413 },
    { holeId: 'D15', x: 0.01778, z: -0.02413 },
    { holeId: 'D16', x: 0.02032, z: -0.02413 },
    { holeId: 'D17', x: 0.02286, z: -0.02413 },
    { holeId: 'D18', x: 0.0254, z: -0.02413 },
    { holeId: 'D19', x: 0.02794, z: -0.02413 },
    { holeId: 'D20', x: 0.03048, z: -0.02413 },
    { holeId: 'D21', x: 0.03302, z: -0.02413 },
    { holeId: 'D22', x: 0.04572, z: -0.02032 },
    { holeId: 'D23', x: 0.04826, z: -0.02032 },
    { holeId: 'D24', x: 0.04572, z: -0.01778 },
    { holeId: 'D25', x: 0.04826, z: -0.01778 },
    { holeId: 'D26', x: 0.04572, z: -0.01524 },
    { holeId: 'D27', x: 0.04826, z: -0.01524 },
    { holeId: 'D28', x: 0.04572, z: -0.0127 },
    { holeId: 'D29', x: 0.04826, z: -0.0127 },
    { holeId: 'D30', x: 0.04572, z: -0.01016 },
    { holeId: 'D31', x: 0.04826, z: -0.01016 },
    { holeId: 'D32', x: 0.04572, z: -0.00762 },
    { holeId: 'D33', x: 0.04826, z: -0.00762 },
    { holeId: 'D34', x: 0.04572, z: -0.00508 },
    { holeId: 'D35', x: 0.04826, z: -0.00508 },
    { holeId: 'D36', x: 0.04572, z: -0.00254 },
    { holeId: 'D37', x: 0.04826, z: -0.00254 },
    { holeId: 'D38', x: 0.04572, z: 0 },
    { holeId: 'D39', x: 0.04826, z: 0 },
    { holeId: 'D40', x: 0.04572, z: 0.00254 },
    { holeId: 'D41', x: 0.04826, z: 0.00254 },
    { holeId: 'D42', x: 0.04572, z: 0.00508 },
    { holeId: 'D43', x: 0.04826, z: 0.00508 },
    { holeId: 'D44', x: 0.04572, z: 0.00762 },
    { holeId: 'D45', x: 0.04826, z: 0.00762 },
    { holeId: 'D46', x: 0.04572, z: 0.01016 },
    { holeId: 'D47', x: 0.04826, z: 0.01016 },
    { holeId: 'D48', x: 0.04572, z: 0.0127 },
    { holeId: 'D49', x: 0.04826, z: 0.0127 },
    { holeId: 'D50', x: 0.04572, z: 0.01524 },
    { holeId: 'D51', x: 0.04826, z: 0.01524 },
    { holeId: 'D52', x: 0.04572, z: 0.01778 },
    { holeId: 'D53', x: 0.04826, z: 0.01778 },
    { holeId: 'GND_1', x: -0.01016, z: 0.02413 },
    { holeId: 'GND_2', x: -0.00762, z: 0.02413 },
    { holeId: 'GND_3', x: -0.024384, z: -0.02413 },
    { holeId: 'GND_4', x: 0.04572, z: 0.02032 },
    { holeId: 'GND_5', x: 0.04826, z: 0.02032 },
    { holeId: 'IOREF', x: -0.02032, z: 0.02413 },
    { holeId: 'NC', x: -0.02286, z: 0.02413 },
    { holeId: 'RESET', x: -0.01778, z: 0.02413 },
    { holeId: 'SCL', x: -0.032004, z: -0.02413 },
    { holeId: 'SDA', x: -0.029464, z: -0.02413 },
    { holeId: 'VIN', x: -0.00508, z: 0.02413 },
  ],
}

/**
 * Shields with pass-through (stackable) headers (9.11, ADR-091): the same 32 sockets as the Uno, in
 * the shield's own coordinates (its origin sits on the host's origin), so legs and a second shield
 * plug in on top. The sensor shield has none.
 */
export const PASS_THROUGH_SHIELD_IDS = [
  'shield_proto',
  'shield_lcd_keypad',
  'shield_motor_l293d',
  'shield_relay_4ch',
  'shield_ethernet',
] as const

export const BOARD_SOCKETS: Readonly<Record<string, readonly SocketHole[]>> = {
  ...BASE_SOCKETS,
  ...Object.fromEntries(PASS_THROUGH_SHIELD_IDS.map((id) => [id, BASE_SOCKETS.uno!])),
}

/**
 * The mini 170-hole breadboard on the prototype shield: 17 columns at 2.54 mm centred at
 * `PROTO_SHIELD_BREADBOARD_CENTER` (board-local x, z). Its holes are ordinary `a1`..`j17` holes.
 */
export const PROTO_SHIELD_ID = 'shield_proto'
export const PROTO_SHIELD_BREADBOARD_CENTER: readonly [number, number] = [0.0065, 0]
