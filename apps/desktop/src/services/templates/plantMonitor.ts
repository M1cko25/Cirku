import { waterDropPose, type WaterItem } from '@cirku/project-format'
import type { ProjectTemplate } from '@/types/templates'
import { QUARTER, TemplateBuilder, WIRE } from './builder'
import { PLANT_MONITOR_ESP32 } from './firmware'

const TANK: WaterItem = {
  id: 'tank-1',
  kind: 'tank',
  name: 'Water tank',
  position: [0.13, 0, 0.14],
  shape: 'box',
  widthM: 0.16,
  depthM: 0.1,
  heightM: 0.12,
  litres: 1.5,
  sensorHolder: false,
}
const POT: WaterItem = {
  id: 'pot-1',
  kind: 'pot',
  name: 'Plant pot',
  position: [-0.12, 0, 0.12],
  widthM: 0.14,
  heightM: 0.12,
  soilMoisturePct: 40,
  drying: 'fast',
}
/** Height of the soil sensor lying on the soil. */
const SOIL_Y = waterDropPose('soil_module', POT.position, [POT])!.position[1]

/**
 * Plant monitor (real API), Phase 8 step 8.7: ESP32 + soil moisture + DHT22 + relay and mini pump,
 * posting readings to the user's own server through the real-internet bridge. The pump
 * stands in a tank with a hose to the plant pot; the soil dries out in minutes and gets wet when
 * the pump runs (Water Simulation v1, ADR-104). Like every
 * template it opens with Real network off (ADR-077, 8.6).
 */
export const plantMonitorTemplate: ProjectTemplate = {
  meta: {
    id: 'plant-monitor',
    name: 'Plant monitor (real API)',
    description:
      'Sends soil moisture and temperature to your own server and waters the plant from a tank when your app says so.',
    boards: ['ESP32'],
    pictureParts: ['esp32_devkit_v1', 'pump_mini'],
  },
  build(options) {
    const b = new TemplateBuilder('Plant monitor', options)
    b.part('router-1', 'wifi_router', 'Wi-Fi router', 0, -0.24, {
      ssid: 'Home',
      password: 'secret',
    })
      // Half a turn: the 5 V side of the DevKit, with most of the pins used here, faces the breadboard.
      .part('esp-1', 'esp32_devkit_v1', 'ESP32', 0, -0.065, {}, Math.PI)
      .part('bb-1', 'breadboard_400', 'Breadboard', 0, 0)
      .part('dht-1', 'dht22', 'DHT22', -0.075, -0.05)
      .part('soil-1', 'soil_module', 'Soil moisture', POT.position[0], 0.09, {}, Math.PI, SOIL_Y)
      .part('relay-1', 'relay_1ch', 'Pump relay', 0.075, 0, {}, -QUARTER)
      .part('pump-1', 'pump_mini', 'Water pump', 0.15, 0.14)
      .part('bat-1', 'battery_aa_2x', 'Pump battery', 0.215, 0.03)
      .seat('d-pump', 'diode_1n4007', 'Pump diode', 'bb-1', 'anode', 'd22')
      // A bare DHT22 needs a pull-up on its data line: column 8 is DATA, column 4 is 3.3 V.
      .seat('r-dht', 'resistor', 'DHT pull-up 10k', 'bb-1', '1', 'd4', { resistance: 10000 })
      // Back rails 5 V and ground, front rails 3.3 V and ground.
      .wire('esp-1.VIN', 'bb-1.top_pos_19', WIRE.v5)
      .wire('esp-1.GND_1', 'bb-1.top_neg_18', WIRE.ground)
      .wire('esp-1.3V3', 'bb-1.bottom_pos_15', WIRE.v3)
      .jumper('bb-1', 'top_neg_3', 'bottom_neg_3', WIRE.ground)
      .jumper('bb-1', 'a4', 'bottom_pos_4', WIRE.v3)
      .wire('dht-1.VCC', 'bb-1.bottom_pos_1', WIRE.v3)
      .wire('dht-1.DATA', 'bb-1.b8', WIRE.data)
      .wire('dht-1.GND', 'bb-1.top_neg_1', WIRE.ground)
      .wire('esp-1.D4', 'bb-1.a8', WIRE.data)
      // The soil sensor runs on 3.3 V, so AO stays within what the ESP32 can read.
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
      .firmware('esp-1', 'arduino', PLANT_MONITOR_ESP32)
      .view([0.03, 0.03, 0.03], [0.05, 0.34, 0.42])
    b.doc.environment = {
      ...b.doc.environment,
      temperatureC: 27,
      humidityPct: 65,
      soilMoisturePct: 70,
      water: {
        items: [TANK, POT],
        hoses: [
          {
            id: 'hose-1',
            from: { kind: 'part', id: 'pump-1' },
            to: { kind: 'item', id: POT.id },
          },
        ],
      },
    }
    b.doc.sensorCurves = [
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
