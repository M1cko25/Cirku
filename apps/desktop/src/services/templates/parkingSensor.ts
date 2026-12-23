import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { PARKING_PI, PARKING_UNO } from './firmware'

/**
 * Uno + HC-SR04 measure the distance; a Pi 4 gateway (Python) turns the serial lines into MQTT and
 * drives an "occupied" relay. The Uno's 5 V TX reaches the Pi's 3.3 V RX through a 1 kΩ / 2 kΩ divider.
 */
export const parkingSensorTemplate: ProjectTemplate = {
  meta: {
    id: 'parking-sensor',
    name: 'Parking sensor',
    description: 'An ultrasonic sensor tells a Pi gateway whether the parking spot is taken.',
    boards: ['Arduino Uno', 'Raspberry Pi 4'],
    pictureParts: ['pi4b', 'ultrasonic_hcsr04'],
  },
  build(options) {
    const b = new TemplateBuilder('Parking sensor', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.35, {
      ssid: 'Home',
      password: 'secret',
    })
      .part('uno-1', 'uno', 'Uno', 0.3, 0.05)
      .part('sonar-1', 'ultrasonic_hcsr04', 'Distance sensor', 0.3, 0.3)
      .part('pi-1', 'pi4b', 'Pi 4 gateway', -0.3, 0.05)
      .part('relay-1', 'relay_1ch', '"Occupied" relay', -0.3, 0.3)
      .part('r-top', 'resistor', 'R1 1k', 0.0, 0.15, { resistance: 1000 })
      .part('r-bottom', 'resistor', 'R2 2k', 0.0, 0.25, { resistance: 2000 })
      .wire('sonar-1.VCC', 'uno-1.5V', WIRE.power)
      .wire('sonar-1.GND', 'uno-1.GND_1', WIRE.ground)
      .wire('sonar-1.TRIG', 'uno-1.D9', WIRE.signal)
      .wire('sonar-1.ECHO', 'uno-1.D10', WIRE.data)
      .wire('uno-1.D1', 'r-top.1', WIRE.serial)
      .part('bb-1', 'breadboard_170', 'Breadboard', 0.0, 0.35)
      // The divider's middle node joins three wires, so it sits on one breadboard column.
      .wire('r-top.2', 'bb-1.a5', WIRE.serial)
      .wire('bb-1.b5', 'pi-1.GPIO15', WIRE.serial)
      .wire('bb-1.c5', 'r-bottom.1', WIRE.serial)
      .wire('r-bottom.2', 'pi-1.GND_2', WIRE.ground)
      .wire('uno-1.GND_2', 'pi-1.GND_4', WIRE.ground)
      .wire('relay-1.VCC', 'pi-1.5V_1', WIRE.power)
      .wire('relay-1.GND', 'pi-1.GND_3', WIRE.ground)
      .wire('relay-1.IN', 'pi-1.GPIO17', WIRE.signal)
      .firmware('uno-1', 'arduino', PARKING_UNO)
      .firmware('pi-1', 'python', PARKING_PI)
    b.doc.environment = {
      ...b.doc.environment,
      people: [
        {
          id: 'car-1',
          name: 'Car',
          // The middle of a 4.2 m car: its front bumper stops 20 cm from the sensor, then it reverses.
          waypoints: [
            [0.3, 0, 4.9],
            [0.3, 0, 2.6],
          ],
          kind: 'car',
          speedPreset: 'slow',
          speedMps: 0.5,
          loopMode: 'ping-pong',
          paused: false,
          visible: true,
        },
      ],
    }
    b.doc.dashboard = {
      widgets: [
        {
          id: 'w-dist',
          type: 'gauge',
          x: 0,
          y: 0,
          w: 4,
          h: 3,
          title: 'Distance',
          topic: 'parking/distance',
          field: 'cm',
          unit: 'cm',
          min: 0,
          max: 400,
        },
        {
          id: 'w-spot',
          type: 'value_tile',
          x: 4,
          y: 0,
          w: 4,
          h: 3,
          title: 'Spot taken (1 = yes)',
          topic: 'parking/occupied',
        },
        {
          id: 'w-chart',
          type: 'line_chart',
          x: 0,
          y: 3,
          w: 12,
          h: 4,
          title: 'Distance over time',
          topic: 'parking/distance',
          field: 'cm',
          unit: 'cm',
          windowSec: 60,
        },
      ],
    }
    return b.doc
  },
}
