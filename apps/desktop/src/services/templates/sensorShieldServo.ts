import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { SENSOR_SHIELD_SERVO_UNO } from './firmwarePhase9'

/** Uno + sensor shield v5; the servo plugs into the D9 G-V-S header and sweeps (the shield is mounted, not wired). */
export const sensorShieldServoTemplate: ProjectTemplate = {
  meta: {
    id: 'sensor-shield-servo',
    name: 'Sensor shield + servo',
    description: 'A servo on a sensor shield header sweeps from 0 to 180 degrees.',
    boards: ['Arduino Uno', 'Sensor shield'],
    pictureParts: ['uno', 'shield_sensor_v5', 'servo_sg90'],
  },
  build(options) {
    const b = new TemplateBuilder('Sensor shield + servo', options)
    b.part('uno-1', 'uno', 'Uno', 0, 0.05)
      .mounted('shield-1', 'shield_sensor_v5', 'Sensor shield', 'uno-1', 'arduino_r3')
      .part('servo-1', 'servo_sg90', 'Servo', 0.15, 0.05)
      // The G-V-S header D9: S is the signal, V is 5 V, G is ground.
      .wire('servo-1.SIG', 'shield-1.D9', WIRE.signal)
      .wire('servo-1.VCC', 'shield-1.D9_V', WIRE.v5)
      .wire('servo-1.GND', 'shield-1.D9_G', WIRE.ground)
      .firmware('uno-1', 'arduino', SENSOR_SHIELD_SERVO_UNO)
      .view([0.06, 0, 0.05], [0.08, 0.19, 0.24])
    return b.doc
  },
}
