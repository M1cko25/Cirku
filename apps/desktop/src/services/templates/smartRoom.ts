import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { SMART_ROOM_ESP32 } from './firmware'

/** ESP32 + PIR + light sensor + lamp relay on Wi-Fi, with a dashboard (the 15-minute lesson). */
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
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.35, {
      ssid: 'Home',
      password: 'secret',
    })
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, 0.05)
      .part('pir-1', 'pir_hcsr501', 'Motion sensor', -0.2, 0.3, { delay_s: 1 }, 0, 0.1)
      .part('ldr-1', 'ldr_module', 'Light sensor', 0.2, 0.3)
      .part('relay-1', 'relay_1ch', 'Lamp relay', 0.3, 0.0)
      .wire('pir-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('pir-1.GND', 'esp-1.GND_1', WIRE.ground)
      .wire('pir-1.OUT', 'esp-1.D27', WIRE.signal)
      .wire('ldr-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('ldr-1.GND', 'esp-1.GND_2', WIRE.ground)
      .wire('ldr-1.AO', 'esp-1.D34', WIRE.data)
      .wire('relay-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('relay-1.GND', 'esp-1.GND_1', WIRE.ground)
      .wire('relay-1.IN', 'esp-1.D26', WIRE.signal)
      .firmware('esp-1', 'arduino', SMART_ROOM_ESP32)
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
