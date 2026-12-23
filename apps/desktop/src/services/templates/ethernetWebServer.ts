import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder, WIRE } from './builder'
import { ETHERNET_DHT_UNO } from './firmwarePhase9'

/**
 * Uno, Ethernet shield and sensor shield stacked (each seated on the one below); the DHT22 plugs
 * into the D2 header of the sensor shield. The Ethernet shield joins the router by cable.
 */
export const ethernetWebServerTemplate: ProjectTemplate = {
  meta: {
    id: 'ethernet-dht-server',
    name: 'Ethernet web server',
    description: 'A web page on a wired Uno shows the temperature and humidity of a DHT22.',
    boards: ['Arduino Uno', 'Ethernet shield', 'Sensor shield'],
    pictureParts: ['uno', 'shield_ethernet', 'dht22'],
  },
  build(options) {
    const b = new TemplateBuilder('Ethernet web server', options)
    b.part('router-1', 'wifi_router', 'Router', 0, -0.3, { ssid: 'Home', password: 'secret' })
      .part('uno-1', 'uno', 'Uno', 0, 0.05)
      .mounted('eth-1', 'shield_ethernet', 'Ethernet shield', 'uno-1', 'arduino_r3')
      .mounted('sensor-shield-1', 'shield_sensor_v5', 'Sensor shield', 'eth-1', 'arduino_r3')
      .part('dht-1', 'dht22', 'DHT22', 0.1, 0.05)
      // G-V-S header D2 (the Ethernet shield keeps D10-D13 for its own SPI bus).
      .wire('dht-1.DATA', 'sensor-shield-1.D2', WIRE.data)
      .wire('dht-1.VCC', 'sensor-shield-1.D2_V', WIRE.v5)
      .wire('dht-1.GND', 'sensor-shield-1.D2_G', WIRE.ground)
      .firmware('uno-1', 'arduino', ETHERNET_DHT_UNO)
      .view([0.03, 0, 0.04], [0.05, 0.19, 0.24])
    b.doc.environment = { ...b.doc.environment, temperatureC: 23, humidityPct: 45 }
    return b.doc
  },
}
