import type { ProjectDocument } from '@cirku/project-format'
import { NIGHT_LIGHT, TANK_REFILL, TRAFFIC_LIGHT } from './exampleSketches'
import { TemplateBuilder, WIRE } from './templates/builder'
import { getProjectBreadboardContacts } from './wireService'

/*
 * Cirku's own first listings in the marketplace (11.8). They are not starter templates: the files in
 * `examples/marketplace/` are made from here by `exampleProjects.test.ts`, and nothing in the app
 * imports this file, so it does not ship.
 */

const options = (id: string) => ({ id, now: '2026-12-24T00:00:00.000Z' })

/** Uno, light sensor and an LED, in a room where a day takes one minute. */
export function nightLight(): ProjectDocument {
  const b = new TemplateBuilder('Night light', options('example-night-light'))
  b.part('uno-1', 'uno', 'Uno', 0, -0.065)
    .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
    .part('light-1', 'ldr_module', 'Light sensor', -0.075, -0.01, {}, Math.PI)
    .seat('r-1', 'resistor', 'Resistor 220', 'bb-1', '1', 'h14', { resistance: 220 })
    .seat('led-1', 'led_5mm', 'Lamp', 'bb-1', 'anode', 'g18', { color: 'yellow' })
    .wire('uno-1.5V', 'bb-1.top_pos_12', WIRE.v5)
    .wire('uno-1.GND_2', 'bb-1.top_neg_13', WIRE.ground)
    .wire('light-1.VCC', 'bb-1.top_pos_1', WIRE.v5)
    .wire('light-1.GND', 'bb-1.top_neg_1', WIRE.ground)
    .wire('light-1.AO', 'uno-1.A0', WIRE.analog)
    .wire('uno-1.D9', 'bb-1.j14', WIRE.signal)
    .firmware('uno-1', 'arduino', NIGHT_LIGHT)
    .view([-0.015, 0, -0.03], [-0.01, 0.17, 0.12])
  ledToGround(b, 'led-1', 'j', 'top_neg_16')
  b.doc.environment = {
    ...b.doc.environment,
    dayNight: {
      enabled: true,
      startHour: 15,
      dayLengthPreset: '1m',
      dayLengthSimSeconds: 60,
    },
  }
  return b.doc
}

/** A flat jumper from the strip of an LED's cathode to a ground rail. */
function ledToGround(b: TemplateBuilder, led: string, row: string, rail: string) {
  const column = cathodeColumn(b, led)
  b.jumper('bb-1', `${row}${column}`, rail, WIRE.ground)
}

function cathodeColumn(b: TemplateBuilder, led: string): number {
  const contact = getProjectBreadboardContacts(b.doc.parts).find(
    (c) => c.from.partInstanceId === led && c.from.pinId === 'cathode',
  )
  return Number(contact!.to.pinId.slice(1))
}

/** Uno, three LEDs and a push button. */
export function trafficLight(): ProjectDocument {
  const b = new TemplateBuilder('Traffic light with a button', options('example-traffic-light'))
  b.part('uno-1', 'uno', 'Uno', 0, -0.065).part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
  const lamps = [
    { color: 'red', pin: 'D11', column: 2 },
    { color: 'yellow', pin: 'D10', column: 9 },
    { color: 'green', pin: 'D9', column: 16 },
  ] as const
  for (const { color, pin, column } of lamps) {
    b.seat(`r-${color}`, 'resistor', `Resistor ${color}`, 'bb-1', '1', `h${column}`, {
      resistance: 220,
    })
      .seat(
        `led-${color}`,
        'led_5mm',
        `${color[0]!.toUpperCase()}${color.slice(1)}`,
        'bb-1',
        'anode',
        `g${column + 4}`,
        { color },
      )
      .wire(`uno-1.${pin}`, `bb-1.j${column}`, WIRE.signal)
    ledToGround(b, `led-${color}`, 'j', `top_neg_${Math.round((column + 3) * 0.83)}`)
  }
  b.seat('button-1', 'button_6x6', 'Cross button', 'bb-1', '1', 'f25')
    .wire('uno-1.D2', 'bb-1.j25', WIRE.signal)
    .wire('uno-1.GND_2', 'bb-1.top_neg_12', WIRE.ground)
    .firmware('uno-1', 'arduino', TRAFFIC_LIGHT)
    .view([0, 0, -0.03], [0, 0.17, 0.12])
  const pressed = getProjectBreadboardContacts(b.doc.parts).find(
    (c) => c.from.partInstanceId === 'button-1' && c.from.pinId === '4',
  )!.to.pinId
  b.jumper('bb-1', `a${pressed.slice(1)}`, 'bottom_neg_24', WIRE.ground)
  b.jumper('bb-1', 'top_neg_25', 'bottom_neg_25', WIRE.ground)
  return b.doc
}

/** Uno, a water level strip in a leaking tank, and a relay with a pump in a store tank. */
export function tankRefill(): ProjectDocument {
  const b = new TemplateBuilder('Tank that refills itself', options('example-tank-refill'))
  b.part('uno-1', 'uno', 'Uno', 0, 0)
    .part('bb-1', 'breadboard_170', 'Breadboard', 0, -0.06)
    .part('relay-1', 'relay_1ch', 'Pump relay', 0.09, 0)
    .part('bat-1', 'battery_aa_2x', 'Pump battery', 0.12, 0.05)
    .part('level-1', 'water_level_sensor', 'Level sensor', -0.13, -0.17, {}, 0, 0)
    .part('pump-1', 'pump_mini', 'Pump', 0.15, -0.17)
    // Column 4 is 5 V, column 14 is ground.
    .wire('uno-1.5V', 'bb-1.a4', WIRE.v5)
    .wire('level-1.VCC', 'bb-1.b4', WIRE.v5)
    .wire('relay-1.VCC', 'bb-1.c4', WIRE.v5)
    .wire('uno-1.GND_1', 'bb-1.a14', WIRE.ground)
    .wire('level-1.GND', 'bb-1.b14', WIRE.ground)
    .wire('relay-1.GND', 'bb-1.c14', WIRE.ground)
    .wire('level-1.SIG', 'uno-1.A0', WIRE.analog)
    .wire('uno-1.D7', 'relay-1.IN', WIRE.signal)
    .wire('bat-1.positive', 'relay-1.COM', WIRE.v3)
    .wire('relay-1.NO', 'pump-1.positive', WIRE.v3)
    .wire('bat-1.negative', 'pump-1.negative', WIRE.ground)
    .firmware('uno-1', 'arduino', TANK_REFILL)
    .view([0.02, 0.02, -0.08], [0.02, 0.4, 0.36])
  b.doc.environment = {
    ...b.doc.environment,
    water: {
      items: [
        {
          id: 'tank-1',
          kind: 'tank',
          name: 'Leaking tank',
          position: [-0.13, 0, -0.17],
          shape: 'box',
          widthM: 0.16,
          depthM: 0.12,
          heightM: 0.08,
          litres: 0.45,
          leak: 'hole',
          sensorHolder: false,
        },
        {
          id: 'store-1',
          kind: 'tank',
          name: 'Store tank',
          position: [0.13, 0, -0.17],
          shape: 'box',
          widthM: 0.2,
          depthM: 0.16,
          heightM: 0.14,
          litres: 4,
          sensorHolder: false,
        },
      ],
      hoses: [
        { id: 'hose-1', from: { kind: 'part', id: 'pump-1' }, to: { kind: 'item', id: 'tank-1' } },
      ],
    },
  }
  return b.doc
}
