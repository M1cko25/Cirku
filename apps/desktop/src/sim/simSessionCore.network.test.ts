// @vitest-environment node
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore, WIFI_ROUTER_PART_ID } from './simSessionCore'
import type { SimBoardConfig, SimSessionConfig } from './simTypes'

/*
 * Phase 5 Stage A exit gates, headless, through the same session core the sim worker runs
 * (ADR-031): an ESP32 HAL sketch and a Raspberry Pi paho-mqtt script talk MQTT through the
 * built-in broker over the network model; and a 10-board networked scene keeps up with real time.
 * AVR boards are left out of the speed gate on purpose: an ATmega328P at 16 MHz costs about
 * 0.9 s of wall time per simulated second each (cycle-accurate avr8js), measured in Stage A.
 */

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(__dirname, '../../../../packages/emulators/src/fixtures')
const HAL_MQTT_WASM = new Uint8Array(readFileSync(join(FIXTURES, 'esp32/hal-mqtt.wasm')))
const PICO_BLINK_UF2 = new Uint8Array(readFileSync(join(FIXTURES, 'rp2040/rom-blink.uf2')))

/** The Pi reads the ESP32's sensor topic and switches the ESP32's LED (home/led). */
const PI_CONTROLLER = `
import json, time
import paho.mqtt.client as mqtt

state = {"readings": 0, "last": None}

def on_connect(client, userdata, flags, reason_code, properties):
    print("pi connected", reason_code)
    client.subscribe("home/sensor")

def on_message(client, userdata, msg):
    data = json.loads(msg.payload)
    state["readings"] += 1
    state["last"] = data["raw"]
    command = "on" if data["raw"] > 2000 else "off"
    client.publish("home/led", command)
    print("pi got", data["n"], data["raw"], "->", command)

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="pi-controller")
client.on_connect = on_connect
client.on_message = on_message
client.connect("broker.cirku.local", 1883, 30)
client.loop_forever()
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

function sessionConfig(boards: { part: PartInstance; board: SimBoardConfig }[]): SimSessionConfig {
  const router = part('router-1', WIFI_ROUTER_PART_ID, [0, 1, 0], {
    ssid: 'Home',
    password: 'secret',
  })
  const parts = [router, ...boards.map((b) => b.part)]
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed: 5,
    parts,
    wires: [],
    contacts: [],
    manifests,
    boards: boards.map((b) => b.board),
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

const esp = (id: string, x: number) => ({
  part: part(id, 'esp32_devkit_v1', [x, 0.8, 1]),
  board: { id, partId: 'esp32_devkit_v1', mcu: 'esp32-hal' as const, hex: '', wasm: HAL_MQTT_WASM },
})
const pi = (id: string, x: number, python: string) => ({
  part: part(id, 'pi4b', [x, 0.8, -1]),
  board: { id, partId: 'pi4b', mcu: 'pi' as const, hex: '', python },
})

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

function textOf(boardId: string, snapshots: { uart: { boardId: string; bytes: number[] }[] }[]) {
  return snapshots
    .flatMap((s) => s.uart.filter((u) => u.boardId === boardId))
    .map((u) => String.fromCharCode(...u.bytes))
    .join('')
}

describe('Phase 5 network gates (headless)', () => {
  it('ESP32 HAL sketch and Pi paho-mqtt script exchange MQTT through the broker', () => {
    const core = new SimSessionCore(
      sessionConfig([esp('esp-1', 3), pi('pi-1', -3, PI_CONTROLLER)]),
      { guestLauncher: createNodeGuestLauncher() },
    )
    cores.push(core)
    const snapshots = []
    const sensor: string[] = []
    core.network!.broker.onTopic((info) => {
      if (info.topic === 'home/sensor') sensor.push(info.topic)
    })
    for (let i = 0; i < 40; i++) {
      core.stepSlices(100)
      snapshots.push(core.takeSnapshot())
    }
    const espText = textOf('esp-1', snapshots)
    const piText = textOf('pi-1', snapshots)
    expect(espText).toContain('mqtt connected')
    expect(piText).toContain('pi connected Success')
    expect(piText).toMatch(/pi got \d+ \d+ -> (on|off)/)
    expect(espText).toMatch(/msg home\/led (on|off)/)
    const topics = core.network!.broker.topics().map((t) => t.topic)
    expect(topics).toEqual(expect.arrayContaining(['home/sensor', 'home/led']))
    const stations = core.network!.net.stations()
    expect(stations.map((s) => [s.id, s.status])).toEqual([
      ['esp-1', 'connected'],
      ['pi-1', 'connected'],
    ])
    expect(sensor.length).toBeGreaterThan(0)
  }, 180_000)

  it('runs a 10-board networked scene (ESP32 HAL, Pi, Pico) at real time or better', () => {
    const boards = [
      ...[1, 2, 3, 4, 5].map((i) => esp(`esp-${i}`, i * 1.5)),
      pi('pi-1', -2, PI_CONTROLLER),
      pi(
        'pi-2',
        -4,
        `from gpiozero import LED\nfrom signal import pause\nLED(17).blink(0.25, 0.25)\npause()\n`,
      ),
      pi(
        'pi-3',
        -6,
        `from gpiozero import LED, Button\nfrom signal import pause\nled = LED(17)\nButton(2).when_pressed = led.toggle\npause()\n`,
      ),
      ...[0, 1].map((i) => ({
        part: part(`pico-${i}`, 'pico', [i * 0.3, 0.8, -2]),
        board: {
          id: `pico-${i}`,
          partId: 'pico',
          mcu: 'rp2040' as const,
          hex: '',
          uf2: PICO_BLINK_UF2,
        },
      })),
    ]
    expect(boards).toHaveLength(10)
    const core = new SimSessionCore(sessionConfig(boards), {
      guestLauncher: createNodeGuestLauncher(),
    })
    cores.push(core)
    // Boot: Pyodide start-up is wall time spent once per Run, not simulation speed.
    core.stepSlices(1000)
    const SIM_MS = 4000
    const started = performance.now()
    for (let i = 0; i < SIM_MS / 100; i++) {
      core.stepSlices(100)
      core.takeSnapshot()
    }
    const wallMs = performance.now() - started
    const ratio = SIM_MS / wallMs
    console.info(
      `10-board scene: ${SIM_MS} ms simulated in ${wallMs.toFixed(0)} ms (${ratio.toFixed(2)}x)`,
    )
    // Wall-clock gate: strict only when this file runs alone (`npm run test:perf`) on a machine
    // with >= 8 logical cores, since each guest board has its own worker. Inside the full suite the
    // other test files share the CPU, so only a sanity floor is checked.
    const strict = process.env.CIRKU_PERF_GATE === '1' && availableParallelism() >= 8
    expect(ratio).toBeGreaterThanOrEqual(strict ? 1 : 0.05)
    const statuses = core.network!.net.stations().map((s) => s.status)
    expect(statuses.every((s) => s === 'connected')).toBe(true)
    expect(core.network!.broker.connectedClients().length).toBe(6)
  }, 300_000)
})
