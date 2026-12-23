import type { FireItem, WaterItem } from '@cirku/project-format'
import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'
import { FIRE_ALARM_UNO } from './firmware'

const FIRE: FireItem = {
  id: 'fire-1',
  kind: 'fire',
  name: 'Fire',
  position: [-0.45, 0, 0],
  sizeM: 0.15,
  smoke: 0.5,
  start: 'delay',
  delaySec: 5,
}
const TANK: WaterItem = {
  id: 'tank-1',
  kind: 'tank',
  name: 'Water tank',
  position: [0, 0, -0.17],
  shape: 'box',
  widthM: 0.16,
  depthM: 0.1,
  heightM: 0.12,
  litres: 1.6,
  sensorHolder: false,
}

/**
 * Uno + flame sensor + MQ-2 + buzzer, and a relay with a pump that puts the fire out through a hose
 * (Fire and Smoke Simulation v1, ADR-106). The fire starts by itself after a few seconds; "Light"
 * in the World panel starts it again.
 */
export const fireAlarmTemplate: ProjectTemplate = {
  meta: {
    id: 'fire-alarm',
    name: 'Fire alarm',
    description: 'Sees a flame and smells smoke, sounds a buzzer and pumps water on the fire.',
    boards: ['Arduino Uno'],
    pictureParts: ['uno', 'flame_sensor'],
  },
  build(options) {
    const b = new TemplateBuilder('Fire alarm', options)
    b.part('uno-1', 'uno', 'Uno', 0, -0.065)
      .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
      // Half a turn: it looks to the left, at the fire.
      .part('flame-1', 'flame_sensor', 'Flame sensor', -0.085, 0, {}, Math.PI)
      .part('mq-1', 'mq2', 'Smoke sensor', -0.085, -0.045, {}, Math.PI)
      .part('relay-1', 'relay_1ch', 'Pump relay', 0.075, 0, {}, -QUARTER)
      .part('pump-1', 'pump_mini', 'Water pump', 0.03, -0.17)
      .part('bat-1', 'battery_aa_2x', 'Pump battery', 0.215, 0.03)
      .seat('buzzer-1', 'buzzer_active', 'Alarm buzzer', 'bb-1', 'negative', 'g10')
      .seat('d-pump', 'diode_1n4007', 'Pump diode', 'bb-1', 'anode', 'd22')
      // Back rails 5 V and ground.
      .wire('uno-1.5V', 'bb-1.top_pos_19', WIRE.v5)
      .wire('uno-1.GND_2', 'bb-1.top_neg_18', WIRE.ground)
      .wire('flame-1.VCC', 'bb-1.top_pos_2', WIRE.v5)
      .wire('flame-1.GND', 'bb-1.top_neg_2', WIRE.ground)
      .wire('flame-1.DO', 'uno-1.D2', WIRE.signal)
      .wire('mq-1.VCC', 'bb-1.top_pos_1', WIRE.v5)
      .wire('mq-1.GND', 'bb-1.top_neg_1', WIRE.ground)
      .wire('mq-1.AO', 'uno-1.A0', WIRE.analog)
      .jumper('bb-1', 'j10', 'top_neg_8', WIRE.ground)
      .wire('uno-1.D8', 'bb-1.j13', WIRE.signal)
      .wire('relay-1.VCC', 'bb-1.top_pos_24', WIRE.v5)
      .wire('relay-1.GND', 'bb-1.top_neg_24', WIRE.ground)
      .wire('relay-1.IN', 'uno-1.D7', WIRE.signal)
      // The pump has its own battery and meets the Uno only at the relay. The diode across it
      // takes the voltage spike when the relay lets go.
      .wire('bat-1.positive', 'relay-1.COM', WIRE.v3)
      .wire('relay-1.NO', 'bb-1.a26', WIRE.v3)
      .wire('pump-1.positive', 'bb-1.b26', WIRE.v3)
      .wire('pump-1.negative', 'bb-1.b22', WIRE.ground)
      .wire('bat-1.negative', 'bb-1.a22', WIRE.ground)
      .firmware('uno-1', 'arduino', FIRE_ALARM_UNO)
      .view([-0.2, 0.08, -0.03], [-0.12, 0.62, 0.98])
    b.doc.environment = {
      ...b.doc.environment,
      water: {
        items: [TANK],
        hoses: [
          {
            id: 'hose-1',
            from: { kind: 'part', id: 'pump-1' },
            to: { kind: 'floor', position: [...FIRE.position] },
          },
        ],
      },
      fire: { items: [FIRE], clearing: 'fast' },
    }
    return b.doc
  },
}
