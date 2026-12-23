import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder } from './builder'
import { SENSE_HAT_WEATHER_PI } from './firmwarePhase9'

/** Pi 4 with a Sense HAT on its 40-pin header: the room temperature on the LED matrix. */
export const senseHatWeatherTemplate: ProjectTemplate = {
  meta: {
    id: 'sense-hat-weather',
    name: 'Sense HAT weather display',
    description: 'A Pi 4 shows the room temperature on the Sense HAT LED matrix.',
    boards: ['Raspberry Pi 4', 'Sense HAT'],
    pictureParts: ['pi4b', 'hat_sense'],
  },
  build(options) {
    const b = new TemplateBuilder('Sense HAT weather display', options)
    b.part('pi-1', 'pi4b', 'Pi 4', 0, 0.05)
      .mounted('sense-1', 'hat_sense', 'Sense HAT', 'pi-1', 'pi_40pin')
      .firmware('pi-1', 'python', SENSE_HAT_WEATHER_PI)
      .view([0, 0, 0.05], [0.02, 0.15, 0.2])
    b.doc.environment = { ...b.doc.environment, temperatureC: 23 }
    return b.doc
  },
}
