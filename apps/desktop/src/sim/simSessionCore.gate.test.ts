// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore, WIFI_ROUTER_PART_ID } from './simSessionCore'
import type { SimBoardConfig, SimSessionConfig } from './simTypes'

/*
 * Phase 5 exit gate, headless, through the session core the sim worker runs:
 * - an ESP32 HAL gateway, a Pico and an Uno in a room publish sensor data over MQTT (the Uno
 *   and the Pico have no Wi-Fi: the Uno sends serial lines to the ESP32's RX2, the Pico to the
 *   Pi's GPIO15, and the gateways forward them);
 * - a Pi 4 runs a gpiozero script: reads a button, drives a relay and forwards MQTT;
 * - the topics a dashboard would bind to carry live values.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const GATE = join(__dirname, '../../../../packages/emulators/src/fixtures/gate')
const ESP32_WASM = new Uint8Array(readFileSync(join(GATE, 'esp32-gateway.wasm')))
const PICO_UF2 = new Uint8Array(readFileSync(join(GATE, 'pico-sensor.uf2')))
const UNO_HEX = readFileSync(join(GATE, 'uno-sensor.hex'), 'utf8')

const PI_GATEWAY = `
import serial
import paho.mqtt.client as mqtt
from gpiozero import Button, OutputDevice

relay = OutputDevice(17)
button = Button(2)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="pi-gateway")

def report():
    client.publish("home/relay", "ON" if relay.value else "OFF", retain=True)

def on_connect(c, userdata, flags, reason_code, properties):
    print("pi connected", reason_code)
    c.subscribe("home/relay/set")

def on_message(c, userdata, msg):
    if msg.payload == b"ON":
        relay.on()
    else:
        relay.off()
    report()

def pressed():
    relay.toggle()
    print("button -> relay", "ON" if relay.value else "OFF")
    report()

button.when_pressed = pressed
client.on_connect = on_connect
client.on_message = on_message
client.connect("broker.cirku.local", 1883, 30)
client.loop_start()

port = serial.Serial("/dev/serial0", 9600, timeout=0.1)
while True:
    line = port.readline().decode().strip()
    if line:
        client.publish("home/pico", line)
`

function part(id: string, partId: string, position: [number, number, number], properties = {}) {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM, position },
    properties,
    pinLabels: {},
  } as PartInstance
}

let wireSeq = 0
function wire(a: string, ap: string, b: string, bp: string): Wire {
  return {
    id: `w${++wireSeq}`,
    from: { partInstanceId: a, pinId: ap },
    to: { partInstanceId: b, pinId: bp },
    color: '#22aa55',
    bends: [],
  }
}

function gateConfig(): SimSessionConfig {
  const parts = [
    part('router-1', WIFI_ROUTER_PART_ID, [0, 1.5, 0], { ssid: 'Home', password: 'secret' }),
    part('esp-1', 'esp32_devkit_v1', [1.5, 0.8, 1]),
    part('uno-1', 'uno', [2, 0.8, 1]),
    part('pico-1', 'pico', [-2, 0.8, 1]),
    part('pi-1', 'pi4b', [-1.5, 0.8, -1]),
    part('btn-1', 'button_6x6', [-1.2, 0.8, -1.2]),
    part('relay-1', 'relay_1ch', [-1.8, 0.8, -1.2]),
    part('bb-1', 'breadboard_170', [2.4, 0, 1.3]),
    part('r-top', 'resistor', [1.8, 0.8, 1.2], { resistance: 1000 }),
    part('r-bottom', 'resistor', [1.8, 0.8, 1.4], { resistance: 2000 }),
  ]
  const wires = [
    // Uno TX (5 V) -> 1 kΩ -> ESP32 RX2 (3.3 V) -> 2 kΩ -> ground: a divider, common ground.
    // Divider on a breadboard: one wire end per pin/hole, rows a-e of a column are one strip.
    wire('uno-1', 'D1', 'bb-1', 'a3'),
    wire('r-top', '1', 'bb-1', 'b3'),
    wire('r-top', '2', 'bb-1', 'b8'),
    wire('esp-1', 'RX2', 'bb-1', 'a8'),
    wire('r-bottom', '1', 'bb-1', 'c8'),
    wire('r-bottom', '2', 'bb-1', 'b13'),
    wire('esp-1', 'GND_1', 'bb-1', 'a13'),
    wire('uno-1', 'GND_1', 'esp-1', 'GND_2'),
    // Pico UART0 TX (GP0) -> Pi RXD (GPIO15), common ground.
    wire('pico-1', 'GP0', 'pi-1', 'GPIO15'),
    wire('pico-1', 'GND_1', 'pi-1', 'GND_2'),
    // Button between GPIO2 (pull-up) and ground.
    wire('pi-1', 'GPIO2', 'btn-1', '1'),
    wire('btn-1', '3', 'pi-1', 'GND_1'),
    // Relay module: 5 V, ground, IN on GPIO17.
    wire('pi-1', '5V_1', 'relay-1', 'VCC'),
    wire('pi-1', 'GND_3', 'relay-1', 'GND'),
    wire('pi-1', 'GPIO17', 'relay-1', 'IN'),
  ]
  const boards: SimBoardConfig[] = [
    { id: 'esp-1', partId: 'esp32_devkit_v1', mcu: 'esp32-hal', hex: '', wasm: ESP32_WASM },
    { id: 'uno-1', partId: 'uno', mcu: 'atmega328p', hex: UNO_HEX },
    { id: 'pico-1', partId: 'pico', mcu: 'rp2040', hex: '', uf2: PICO_UF2 },
    { id: 'pi-1', partId: 'pi4b', mcu: 'pi', hex: '', python: PI_GATEWAY },
  ]
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 11,
    parts,
    wires,
    contacts: [],
    manifests,
    boards,
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

function lastValue(core: SimSessionCore, topic: string): string | undefined {
  const t = core.network!.broker.topics().find((x) => x.topic === topic)
  return t ? new TextDecoder().decode(t.payload) : undefined
}

describe('Phase 5 exit gate (headless)', () => {
  it('ESP32 HAL + Pico + Uno publish over MQTT; a Pi 4 reads a button, drives a relay, forwards MQTT', async () => {
    const core = new SimSessionCore(gateConfig(), { guestLauncher: createNodeGuestLauncher() })
    // Boot the guests the way the sim worker does (a browser cannot start a worker while blocked).
    await core.bootGuests()
    cores.push(core)
    const serial: Record<string, string> = {}
    let visuals: Record<string, unknown> = {}
    const run = (ms: number) => {
      for (let i = 0; i < ms / 100; i++) {
        core.stepSlices(100)
        const snap = core.takeSnapshot()
        if (snap.visuals) visuals = snap.visuals
        for (const u of snap.uart) {
          serial[u.boardId] = (serial[u.boardId] ?? '') + String.fromCharCode(...u.bytes)
        }
      }
    }
    run(4000)

    // Sensor data from all three microcontrollers reaches the broker.
    expect(JSON.parse(lastValue(core, 'home/esp32')!)).toHaveProperty('raw')
    expect(JSON.parse(lastValue(core, 'home/uno')!)).toHaveProperty('a0')
    expect(JSON.parse(lastValue(core, 'home/pico')!)).toHaveProperty('adc')
    expect(serial['esp-1']).toContain('fwd {"n":')
    expect(serial['pi-1']).toContain('pi connected Success')

    // Button press on the Pi toggles the relay and is forwarded over MQTT.
    const relayEnergized = () =>
      (visuals['relay-1'] as { energized?: boolean } | undefined)?.energized
    core.setButtonPressed('btn-1', true)
    run(300)
    core.setButtonPressed('btn-1', false)
    run(300)
    expect(serial['pi-1']).toContain('button -> relay ON')
    expect(lastValue(core, 'home/relay')).toBe('ON')
    expect(relayEnergized()).toBe(true)

    // A dashboard switch (publish from the app) turns the relay off through the Pi.
    expect(core.mqttPublish('home/relay/set', 'OFF')).toBe(true)
    run(500)
    expect(lastValue(core, 'home/relay')).toBe('OFF')
    expect(relayEnergized()).toBe(false)

    const stations = core.network!.net.stations().map((s) => [s.id, s.status])
    expect(stations).toEqual([
      ['esp-1', 'connected'],
      ['pi-1', 'connected'],
    ])
  }, 300_000)
})
