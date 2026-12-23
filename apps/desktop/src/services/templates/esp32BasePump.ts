import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'
import { ESP32_PUMP_SERVO } from './firmwarePhase9'

/**
 * ESP32 DevKit in its 38-pin base board, powered from a 12 V bench supply on the DC jack. A relay on
 * the RX2 header switches the pump from the base's 5 V rail; a servo sits on the D4 header.
 */
export const esp32BasePumpTemplate: ProjectTemplate = {
  meta: {
    id: 'esp32-base-pump',
    name: 'ESP32 base: pump and servo',
    description:
      'An ESP32 on a 12 V base board waters with a pump through a relay and moves a servo.',
    boards: ['ESP32', 'ESP32 base board'],
    pictureParts: ['base_esp32_38', 'relay_1ch', 'pump_mini'],
  },
  build(options) {
    const b = new TemplateBuilder('ESP32 base: pump and servo', options)
    b.part('psu-1', 'bench_psu', '12 V supply', 0, -0.25, { v_set: 12 })
      .part('base-1', 'base_esp32_38', 'ESP32 base board', 0, 0.05)
      .mounted('esp-1', 'esp32_devkit_v1', 'ESP32', 'base-1', 'esp32_devkit_30')
      .part('relay-1', 'relay_1ch', 'Pump relay', -0.08, 0.05, {}, QUARTER)
      .part('pump-1', 'pump_mini', 'Pump', -0.19, 0.0, {}, Math.PI)
      .part('servo-1', 'servo_sg90', 'Servo', 0.17, 0.05)
      // Power in: the supply on the DC jack pins; the base makes 5 V and 3.3 V from it.
      .wire('psu-1.positive', 'base-1.DC_IN', WIRE.v12)
      .wire('psu-1.negative', 'base-1.GND_JACK', WIRE.ground)
      // Relay module on the RX2 header (GPIO16): S = IN, V = 5 V rail, G = ground.
      .wire('relay-1.IN', 'base-1.RX2', WIRE.signal)
      .wire('relay-1.VCC', 'base-1.RX2_V', WIRE.v5)
      .wire('relay-1.GND', 'base-1.RX2_G', WIRE.ground)
      // The pump is a 3-5 V one: base 5 V, relay contacts COM and NO, pump, base ground.
      .wire('base-1.5V', 'relay-1.COM', WIRE.v5)
      .wire('relay-1.NO', 'pump-1.positive', WIRE.v5)
      .wire('pump-1.negative', 'base-1.GND_1', WIRE.ground)
      // Servo on the D4 header (GPIO4).
      .wire('servo-1.SIG', 'base-1.D4', WIRE.signal)
      .wire('servo-1.VCC', 'base-1.D4_V', WIRE.v5)
      .wire('servo-1.GND', 'base-1.D4_G', WIRE.ground)
      .firmware('esp-1', 'arduino', ESP32_PUMP_SERVO)
      .view([-0.01, 0, 0.03], [0.01, 0.28, 0.33])
    return b.doc
  },
}
