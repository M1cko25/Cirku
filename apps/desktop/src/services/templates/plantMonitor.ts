import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { PLANT_MONITOR_ESP32 } from './firmware'

/**
 * Plant monitor (real API), Phase 8 step 8.7: ESP32 + soil moisture + DHT22 + relay and mini pump,
 * posting readings to the user's own server through the real-internet bridge. The soil sensor has
 * a Drying soil curve (a day in 10 minutes) that jumps back when the pump runs. Like every
 * template it opens with Real network off (ADR-077, 8.6).
 */
export const plantMonitorTemplate: ProjectTemplate = {
  meta: {
    id: 'plant-monitor',
    name: 'Plant monitor (real API)',
    description:
      'Sends soil moisture and temperature to your own server and waters when your app says so.',
    boards: ['ESP32'],
    pictureParts: ['esp32_devkit_v1', 'pump_mini'],
  },
  build(options) {
    const b = new TemplateBuilder('Plant monitor', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.35, {
      ssid: 'Home',
      password: 'secret',
    })
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, 0.05)
      .part('soil-1', 'soil_module', 'Soil moisture', -0.2, 0.3)
      .part('dht-1', 'dht22', 'DHT22', 0.05, 0.3)
      .part('relay-1', 'relay_1ch', 'Pump relay', 0.3, 0.0)
      .part('pump-1', 'pump_mini', 'Water pump', 0.45, 0.25)
      .part('bat-1', 'battery_aa_2x', 'Pump battery', 0.55, -0.05)
      .wire('soil-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('soil-1.GND', 'esp-1.GND_2', WIRE.ground)
      .wire('soil-1.AO', 'esp-1.D34', WIRE.data)
      .wire('dht-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('dht-1.GND', 'esp-1.GND_2', WIRE.ground)
      .wire('dht-1.DATA', 'esp-1.D4', WIRE.data)
      .wire('relay-1.VCC', 'esp-1.3V3', WIRE.power)
      .wire('relay-1.GND', 'esp-1.GND_1', WIRE.ground)
      .wire('relay-1.IN', 'esp-1.D26', WIRE.signal)
      .wire('bat-1.positive', 'relay-1.COM', WIRE.power)
      .wire('relay-1.NO', 'pump-1.positive', WIRE.power)
      .wire('pump-1.negative', 'bat-1.negative', WIRE.ground)
      .firmware('esp-1', 'arduino', PLANT_MONITOR_ESP32)
    b.doc.environment = {
      ...b.doc.environment,
      temperatureC: 27,
      humidityPct: 65,
      soilMoisturePct: 70,
    }
    b.doc.sensorCurves = [
      {
        partInstanceId: 'soil-1',
        field: 'soilMoisturePct',
        curve: { kind: 'dryingSoil', start: 75, ratePerHour: 3, min: 5 },
        dayLengthSec: 600,
      },
      {
        partInstanceId: 'dht-1',
        field: 'temperatureC',
        curve: { kind: 'dayNight', min: 22, max: 33, peakHour: 14 },
        dayLengthSec: 600,
      },
    ]
    // Real network starts off; the hosts the sketch uses are listed so the user only flips the switch.
    b.doc.realNetwork = {
      enabled: false,
      defaultRoute: 'mock',
      hosts: [
        { host: 'localhost:3000', route: 'real' },
        { host: 'broker.hivemq.com', route: 'real' },
      ],
    }
    b.doc.dashboard = {
      widgets: [
        {
          id: 'w-note',
          type: 'value_tile',
          x: 0,
          y: 0,
          w: 12,
          h: 2,
          title: 'Soil over MQTT (set MQTT_HOST in the sketch)',
          topic: 'cirku/plant/plant-1/soil',
          unit: '%',
        },
      ],
    }
    return b.doc
  },
}
