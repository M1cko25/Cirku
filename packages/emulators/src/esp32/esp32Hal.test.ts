import { readFileSync } from 'node:fs'
import {
  HttpMockServer,
  MqttBroker,
  MqttClient,
  NetworkModel,
  SimScheduler,
  utf8Decode,
  type SimEvent,
} from '@cirku/sim-core'
import { afterEach, describe, expect, it } from 'vitest'
import { createAvrSimDevice } from '../avr/avrSimDevice'
import { GuestEmulator } from '../guest/GuestEmulator'
import { createNodeGuestLauncher } from '../guest/nodeLauncher'
import { ESP32_HAL_PROFILE } from './esp32Profile'

/*
 * ESP32 HAL (step 5.2): fixtures/esp32/hal-mqtt.ino compiled against packages/esp32-hal to
 * WebAssembly, running as a guest board on the network model and the built-in broker.
 */

const WASM_URL = new URL('../fixtures/esp32/hal-mqtt.wasm', import.meta.url)
const launcher = createNodeGuestLauncher()
const running: GuestEmulator[] = []
afterEach(() => {
  for (const g of running.splice(0)) g.dispose()
})

function scene(seed = 3) {
  const net = new NetworkModel({ seed })
  const broker = new MqttBroker(net)
  const http = new HttpMockServer(net)
  net.upsertAccessPoint({ id: 'router', ssid: 'Home', password: 'secret', position: [0, 2, 0] })
  net.addStation({ id: 'esp-1', position: [4, 1, 0] })
  const esp = new GuestEmulator({
    deviceId: 'esp-1',
    kind: 'esp32-hal',
    profile: ESP32_HAL_PROFILE,
    program: new Uint8Array(readFileSync(WASM_URL)),
    launcher,
    seed,
    network: { net, stationId: 'esp-1' },
  })
  running.push(esp)
  const scheduler = new SimScheduler({ seed })
  scheduler.registerDevice(net)
  scheduler.registerDevice(broker)
  scheduler.registerDevice(createAvrSimDevice(esp))
  const events: SimEvent[] = []
  scheduler.bus.onAny((e) => events.push(e))
  const run = (ms: number) => {
    for (let i = 0; i < ms; i++) scheduler.stepSliceSync()
  }
  return { net, broker, http, esp, scheduler, events, run }
}

describe('ESP32 HAL sketch (WebAssembly guest)', () => {
  it('joins Wi-Fi, uses HTTP and I2C, publishes readings and obeys MQTT commands', () => {
    const { net, esp, events, run } = scene()
    const i2cWrites: number[][] = []
    esp.registerI2cDevice(0x48, { onWrite: (d) => i2cWrites.push(Array.from(d)) })
    esp.setAdc(ESP32_HAL_PROFILE.adcPins!.D34!, 1.65) // half scale on GPIO34

    net.addStation({ id: 'phone', position: [1, 1, 0] })
    net.wifiBegin('phone', 'Home', 'secret')
    const phone = new MqttClient(net, 'phone')
    const readings: string[] = []
    phone.onMessage = (m) => readings.push(utf8Decode(m.payload))
    run(700)
    phone.connect({ clientId: 'phone' })
    run(100)
    phone.subscribe('home/sensor')
    run(1400)
    phone.publish('home/led', 'on')
    run(300)
    const led = events.filter(
      (e): e is Extract<SimEvent, { type: 'pin:change' }> =>
        e.type === 'pin:change' && e.pinId === 'D2',
    )
    phone.publish('home/led', 'off')
    run(300)

    const text = esp.stdout.join('\n')
    expect(esp.exited).toBeNull()
    expect(text).toMatch(/wifi 192\.168\.1\.10\d/)
    expect(text).toContain('http 200 body')
    expect(text).toContain('i2c 0')
    expect(text).toContain('mqtt connected')
    expect(text).toContain('msg home/led on')
    expect(text).toContain('msg home/led off')
    expect(i2cWrites).toEqual([[0]])
    expect(led.some((e) => e.level === true)).toBe(true)
    expect(esp.getPinState('LED_BUILTIN')).toBe('output_low')
    // Published every 500 ms with the potentiometer at half scale (12-bit ADC).
    expect(readings.length).toBeGreaterThanOrEqual(3)
    expect(readings[0]).toMatch(/^\{"n":\d+,"raw":2048\}$/)
  }, 120_000)

  it('runs a polling loop() cheaply: about one host round trip per slice', () => {
    const { esp, run } = scene()
    const started = performance.now()
    run(3000)
    const wallMs = performance.now() - started
    expect(esp.stdout.join('\n')).toContain('mqtt connected')
    // 3 s of simulated time well under 3 s of wall time (the first slice includes start-up).
    expect(wallMs).toBeLessThan(3000)
  }, 120_000)

  it('is deterministic', () => {
    const digest = () => {
      const { esp, events, run } = scene(11)
      run(1500)
      return JSON.stringify([esp.stdout, events.map((e) => `${e.type}:${e.timeNs}`)])
    }
    expect(digest()).toBe(digest())
  }, 120_000)
})
