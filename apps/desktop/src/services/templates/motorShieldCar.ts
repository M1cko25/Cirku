import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { MOTOR_CAR_UNO } from './firmwarePhase9'

/** Uno + L293D motor shield, two TT motors (left M1, right M2) and a 9 V motor battery. */
export const motorShieldCarTemplate: ProjectTemplate = {
  meta: {
    id: 'motor-shield-car',
    name: 'Motor shield car',
    description: 'Two TT motors on an L293D motor shield drive forward and turn.',
    boards: ['Arduino Uno', 'Motor shield'],
    pictureParts: ['uno', 'shield_motor_l293d', 'tt_motor'],
  },
  build(options) {
    const b = new TemplateBuilder('Motor shield car', options)
    b.part('uno-1', 'uno', 'Uno', 0, 0.05)
      .mounted('motor-shield-1', 'shield_motor_l293d', 'Motor shield', 'uno-1', 'arduino_r3')
      .part('motor-left', 'tt_motor', 'Left motor', -0.14, 0.05)
      .part('motor-right', 'tt_motor', 'Right motor', 0.14, 0.05, {}, Math.PI)
      .part('battery-1', 'battery_9v', 'Motor battery', 0, 0.14)
      .wire('motor-left.positive', 'motor-shield-1.M1A', WIRE.signal)
      .wire('motor-left.negative', 'motor-shield-1.M1B', WIRE.data)
      .wire('motor-right.positive', 'motor-shield-1.M2A', WIRE.signal)
      .wire('motor-right.negative', 'motor-shield-1.M2B', WIRE.data)
      .wire('battery-1.positive', 'motor-shield-1.EXT_PWR_PLUS', WIRE.v12)
      .wire('battery-1.negative', 'motor-shield-1.EXT_PWR_GND', WIRE.ground)
      .firmware('uno-1', 'arduino', MOTOR_CAR_UNO)
      .view([0, 0, 0.06], [0.02, 0.27, 0.34])
    return b.doc
  },
}
