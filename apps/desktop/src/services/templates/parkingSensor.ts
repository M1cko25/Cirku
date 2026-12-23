import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { PARKING_PI, PARKING_UNO } from './firmware'

/** The sensor looks along +Z, at the car that drives in towards it. */
const SONAR_X = 0.055
const SONAR_Z = 0.07

/**
 * Uno + HC-SR04 measure the distance; a Pi 4 gateway (Python) turns the serial lines into MQTT and
 * drives an "occupied" relay. The Uno's 5 V TX reaches the Pi's 3.3 V RX through a 1 kΩ / 2 kΩ divider on a
 * mini breadboard.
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
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.24, {
      ssid: 'Home',
      password: 'secret',
    })
      .part('pi-1', 'pi4b', 'Pi 4 gateway', -0.075, 0)
      .part('uno-1', 'uno', 'Uno', 0.055, 0)
      .part('bb-1', 'breadboard_170', 'Breadboard', 0, -0.065)
      .part('relay-1', 'relay_1ch', '"Occupied" relay', -0.165, -0.02, {}, Math.PI)
      .part('sonar-1', 'ultrasonic_hcsr04', 'Distance sensor', SONAR_X, SONAR_Z)
      // The divider sits in the breadboard and shares strips: column 4 is ground (both boards and
      // R2), column 8 the middle (R2, R1 and the Pi's RX), column 12 the Uno's TX.
      .seat('r-bottom', 'resistor', 'R2 2k', 'bb-1', '1', 'e4', { resistance: 2000 })
      .seat('r-top', 'resistor', 'R1 1k', 'bb-1', '1', 'd8', { resistance: 1000 })
      .wire('uno-1.D1', 'bb-1.a12', WIRE.serial)
      .wire('pi-1.GPIO15', 'bb-1.a8', WIRE.serial)
      .wire('pi-1.GND_1', 'bb-1.a4', WIRE.ground)
      .wire('uno-1.GND_3', 'bb-1.b4', WIRE.ground)
      .wire('sonar-1.VCC', 'uno-1.5V', WIRE.v5)
      .wire('sonar-1.GND', 'uno-1.GND_1', WIRE.ground)
      .wire('sonar-1.TRIG', 'uno-1.D9', WIRE.signal)
      .wire('sonar-1.ECHO', 'uno-1.D10', WIRE.data)
      .wire('relay-1.VCC', 'pi-1.5V_1', WIRE.v5)
      .wire('relay-1.GND', 'pi-1.GND_2', WIRE.ground)
      .wire('relay-1.IN', 'pi-1.GPIO17', WIRE.signal)
      .firmware('uno-1', 'arduino', PARKING_UNO)
      .firmware('pi-1', 'python', PARKING_PI)
      .view([-0.02, 0, -0.01], [0, 0.23, 0.24])
    b.doc.environment = {
      ...b.doc.environment,
      people: [
        {
          id: 'car-1',
          name: 'Car',
          // The middle of a 4.2 m car: its front bumper stops 20 cm from the sensor, then it reverses.
          waypoints: [
            [SONAR_X, 0, SONAR_Z + 4.6],
            [SONAR_X, 0, SONAR_Z + 2.3],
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
