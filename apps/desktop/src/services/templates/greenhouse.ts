import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'
import { GREENHOUSE_ESP32 } from './firmware'

/** ESP32 + soil moisture + light sensor + relay and battery pump on Wi-Fi, with a dashboard. */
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
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.24, {
      ssid: 'Home',
      password: 'secret',
    })
      // Half a turn: the 5 V side of the DevKit, with most of the pins used here, faces the breadboard.
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, -0.065, {}, Math.PI)
      .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
      .part('ldr-1', 'ldr_module', 'Light sensor', -0.08, -0.03, {}, Math.PI)
      .part('soil-1', 'soil_module', 'Soil moisture', -0.08, 0.03, {}, Math.PI)
      .part('relay-1', 'relay_1ch', 'Pump relay', 0.075, 0, {}, -QUARTER)
      .part('pump-1', 'pump_mini', 'Water pump', 0.085, 0.075)
      .part('bat-1', 'battery_aa_2x', 'Pump battery', 0.215, 0.03)
      .seat('d-pump', 'diode_1n4007', 'Pump diode', 'bb-1', 'anode', 'd22')
      // Back rails 5 V and ground, front rails 3.3 V and ground.
      .wire('esp-1.VIN', 'bb-1.top_pos_19', WIRE.v5)
      .wire('esp-1.GND_1', 'bb-1.top_neg_18', WIRE.ground)
      .wire('esp-1.3V3', 'bb-1.bottom_pos_15', WIRE.v3)
      .jumper('bb-1', 'top_neg_3', 'bottom_neg_3', WIRE.ground)
      // Both sensors run on 3.3 V, so AO stays within what the ESP32 can read.
      .wire('ldr-1.VCC', 'bb-1.bottom_pos_1', WIRE.v3)
      .wire('ldr-1.GND', 'bb-1.top_neg_1', WIRE.ground)
      .wire('ldr-1.AO', 'esp-1.D35', WIRE.data)
      .wire('soil-1.VCC', 'bb-1.bottom_pos_2', WIRE.v3)
      .wire('soil-1.GND', 'bb-1.bottom_neg_1', WIRE.ground)
      .wire('soil-1.AO', 'esp-1.D34', WIRE.analog)
      .wire('relay-1.VCC', 'bb-1.top_pos_24', WIRE.v5)
      .wire('relay-1.GND', 'bb-1.top_neg_24', WIRE.ground)
      .wire('relay-1.IN', 'esp-1.D26', WIRE.signal)
      // The pump has its own battery and meets the ESP32 only at the relay. The diode across it
      // takes the voltage spike when the relay lets go.
      .wire('bat-1.positive', 'relay-1.COM', WIRE.v3)
      .wire('relay-1.NO', 'bb-1.a26', WIRE.v3)
      .wire('pump-1.positive', 'bb-1.b26', WIRE.v3)
      .wire('pump-1.negative', 'bb-1.b22', WIRE.ground)
      .wire('bat-1.negative', 'bb-1.a22', WIRE.ground)
      .firmware('esp-1', 'arduino', GREENHOUSE_ESP32)
      .view([0.05, 0, 0], [0.06, 0.26, 0.27])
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
