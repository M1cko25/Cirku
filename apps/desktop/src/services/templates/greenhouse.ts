import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { GREENHOUSE_ESP32 } from './firmware'

/** ESP32 + soil moisture + light sensor + pump relay on Wi-Fi, with a dashboard. */
export const greenhouseTemplate: ProjectTemplate = {
  meta: {
    id: 'greenhouse',
    name: 'Greenhouse',
    description: 'Waters the plants when the soil is dry and reports soil moisture and light.',
    boards: ['ESP32'],
    pictureParts: ['esp32_devkit_v1', 'soil_module'],
  },
  build(options) {
    const b = new TemplateBuilder('Greenhouse', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.35, {
      ssid: 'Home',
      password: 'secret',
    })
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, 0.05)
      .part('soil-1', 'soil_module', 'Soil moisture', -0.2, 0.3)
      .part('ldr-1', 'ldr_module', 'Light sensor', 0.2, 0.3)
      .part('relay-1', 'relay_1ch', 'Pump relay', 0.3, 0.0)
      .wire('soil-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('soil-1.GND', 'esp-1.GND_2', WIRE.ground)
      .wire('soil-1.AO', 'esp-1.D34', WIRE.data)
      .wire('ldr-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('ldr-1.GND', 'esp-1.GND_2', WIRE.ground)
      .wire('ldr-1.AO', 'esp-1.D35', WIRE.data)
      .wire('relay-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('relay-1.GND', 'esp-1.GND_1', WIRE.ground)
      .wire('relay-1.IN', 'esp-1.D26', WIRE.signal)
      .firmware('esp-1', 'arduino', GREENHOUSE_ESP32)
    b.doc.environment = {
      ...b.doc.environment,
      temperatureC: 26,
      humidityPct: 70,
      lightLux: 600,
      soilMoisturePct: 25,
    }
    b.doc.dashboard = {
      widgets: [
        {
          id: 'w-soil',
          type: 'gauge',
          x: 0,
          y: 0,
          w: 4,
          h: 3,
          title: 'Soil moisture',
          topic: 'greenhouse/soil',
          field: 'pct',
          unit: '%',
          min: 0,
          max: 100,
        },
        {
          id: 'w-light',
          type: 'value_tile',
          x: 4,
          y: 0,
          w: 4,
          h: 3,
          title: 'Light',
          topic: 'greenhouse/light',
          field: 'raw',
        },
        {
          id: 'w-pump',
          type: 'switch',
          x: 8,
          y: 0,
          w: 4,
          h: 3,
          title: 'Pump',
          topic: 'greenhouse/pump',
          publishTopic: 'greenhouse/pump/set',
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
          title: 'Soil moisture over time',
          topic: 'greenhouse/soil',
          field: 'pct',
          unit: '%',
          windowSec: 60,
        },
      ],
    }
    return b.doc
  },
}
