import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'
import { SMART_ROOM_ESP32 } from './firmware'

/** ESP32 + PIR + light sensor + a relay that switches a lamp, on Wi-Fi, with a dashboard (the 15-minute lesson). */
export const smartRoomTemplate: ProjectTemplate = {
  meta: {
    id: 'smart-room',
    name: 'Smart room',
    description: 'A lamp that comes on when someone walks in and the room is dark.',
    boards: ['ESP32'],
    pictureParts: ['esp32_devkit_v1', 'pir_hcsr501'],
  },
  build(options) {
    const b = new TemplateBuilder('Smart room', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.24, {
      ssid: 'Home',
      password: 'secret',
    })
      // Half a turn: the 5 V side of the DevKit, with every pin used here but 3V3, faces the breadboard.
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, -0.065, {}, Math.PI)
      .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
      .part('pir-1', 'pir_hcsr501', 'Motion sensor', -0.075, -0.07, { delay_s: 1 })
      .part('ldr-1', 'ldr_module', 'Light sensor', -0.08, 0, {}, Math.PI)
      .part('relay-1', 'relay_1ch', 'Lamp relay', 0.075, 0, {}, -QUARTER)
      // The lamp the relay switches: 5 V, relay contact, resistor across the gap, LED, ground.
      .seat('r-lamp', 'resistor', 'Lamp 220', 'bb-1', '1', 'd28', { resistance: 220 }, QUARTER)
      .seat('lamp-1', 'led_5mm', 'Lamp', 'bb-1', 'anode', 'h28', { color: 'yellow' })
      // Back rails 5 V and ground, front rails 3.3 V and ground.
      .wire('esp-1.VIN', 'bb-1.top_pos_19', WIRE.v5)
      .wire('esp-1.GND_1', 'bb-1.top_neg_18', WIRE.ground)
      .wire('esp-1.3V3', 'bb-1.bottom_pos_15', WIRE.v3)
      .jumper('bb-1', 'top_neg_3', 'bottom_neg_3', WIRE.ground)
      .wire('pir-1.VCC', 'bb-1.top_pos_1', WIRE.v5)
      .wire('pir-1.GND', 'bb-1.top_neg_1', WIRE.ground)
      .wire('pir-1.OUT', 'esp-1.D27', WIRE.signal)
      // The light sensor runs on 3.3 V, so AO stays within what the ESP32 can read.
      .wire('ldr-1.VCC', 'bb-1.bottom_pos_1', WIRE.v3)
      .wire('ldr-1.GND', 'bb-1.bottom_neg_1', WIRE.ground)
      .wire('ldr-1.AO', 'esp-1.D34', WIRE.analog)
      .wire('relay-1.VCC', 'bb-1.top_pos_24', WIRE.v5)
      .wire('relay-1.GND', 'bb-1.top_neg_24', WIRE.ground)
      .wire('relay-1.IN', 'esp-1.D26', WIRE.data)
      .wire('bb-1.top_pos_25', 'relay-1.COM', WIRE.v5)
      .wire('relay-1.NO', 'bb-1.a28', WIRE.v5)
      .jumper('bb-1', 'j27', 'top_neg_22', WIRE.ground)
      .firmware('esp-1', 'arduino', SMART_ROOM_ESP32)
      .view([0, 0, -0.025], [0.02, 0.2, 0.19])
    b.doc.environment = {
      ...b.doc.environment,
      lightLux: 20,
      people: [
        {
          id: 'person-1',
          name: 'Visitor',
          waypoints: [
            [-1.5, 0, 1.8],
            [1.5, 0, 1.8],
          ],
          speedPreset: 'walk',
          speedMps: 1.2,
          loopMode: 'ping-pong',
          paused: false,
          visible: true,
        },
      ],
    }
    b.doc.dashboard = {
      widgets: [
        {
          id: 'w-light',
          type: 'gauge',
          x: 0,
          y: 0,
          w: 4,
          h: 3,
          title: 'Light level',
          topic: 'room/light',
          field: 'raw',
          min: 0,
          max: 4095,
        },
        {
          id: 'w-motion',
          type: 'value_tile',
          x: 4,
          y: 0,
          w: 4,
          h: 3,
          title: 'Motion',
          topic: 'room/motion',
        },
        {
          id: 'w-lamp',
          type: 'switch',
          x: 8,
          y: 0,
          w: 4,
          h: 3,
          title: 'Lamp',
          topic: 'room/lamp',
          publishTopic: 'room/lamp/set',
          onPayload: 'ON',
          offPayload: 'OFF',
        },
        {
          id: 'w-chart',
          type: 'line_chart',
          x: 0,
          y: 3,
          w: 12,
          h: 4,
          title: 'Light over time',
          topic: 'room/light',
          field: 'raw',
          windowSec: 60,
        },
      ],
    }
    return b.doc
  },
}
