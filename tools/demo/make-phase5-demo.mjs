// Writes the Phase 5 demo project (exit-gate scene with screens): a Wi-Fi router, an ESP32 HAL
// gateway, an Uno and a Pico sending readings over serial wires, a Pi 4 with a button and a relay
// forwarding MQTT, and a dashboard bound to their topics.
// Usage: node tools/demo/make-phase5-demo.mjs [out=apps/desktop/perf/phase5-demo.cirku]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const pf = await jiti.import('../../packages/project-format/src/index.ts')
const out = process.argv[2] ?? 'apps/desktop/perf/phase5-demo.cirku'
const GATE = 'packages/emulators/src/fixtures/gate'
const read = (p) => readFileSync(join(GATE, p), 'utf8')

const PI_MAIN = `# Pi 4 gateway: Pico readings from /dev/serial0 -> MQTT, button toggles the relay.
import serial
import paho.mqtt.client as mqtt
from gpiozero import Button, OutputDevice

relay = OutputDevice(17)
button = Button(2)
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="pi-gateway")

def report():
    client.publish("home/relay", "ON" if relay.value else "OFF", retain=True)

def on_connect(c, userdata, flags, reason_code, properties):
    print("connected to broker:", reason_code)
    c.subscribe("home/relay/set")

def on_message(c, userdata, msg):
    relay.on() if msg.payload == b"ON" else relay.off()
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
        print("pico:", line)
        client.publish("home/pico", line)
`

const T = (x, z, ry = 0) => ({
  ...pf.IDENTITY_TRANSFORM,
  position: [x, 0, z],
  rotation: [0, Math.sin(ry / 2), 0, Math.cos(ry / 2)],
})
const part = (id, partId, name, t, properties = {}) => ({
  id,
  partId,
  name,
  transform: t,
  properties,
  pinLabels: {},
})
let n = 0
const wire = (a, ap, b, bp, color) => ({
  id: `wire-${++n}`,
  from: { partInstanceId: a, pinId: ap },
  to: { partInstanceId: b, pinId: bp },
  color,
  bends: [],
})

const doc = pf.createEmptyProject({
  id: 'phase5-demo',
  name: 'Phase 5 demo: smart room',
  now: '2026-12-17T00:00:00.000Z',
})
doc.parts = [
  part('router-1', 'wifi_router', 'Wi-Fi router', T(0, -0.35), { ssid: 'Home', password: 'secret' }),
  part('esp-1', 'esp32_devkit_v1', 'ESP32 gateway', T(0.3, 0.05)),
  part('uno-1', 'uno', 'Uno sensor', T(0.3, 0.3)),
  part('pico-1', 'pico', 'Pico sensor', T(-0.3, 0.3)),
  part('pi-1', 'pi4b', 'Pi 4 gateway', T(-0.3, 0.0)),
  part('btn-1', 'button_6x6', 'Button', T(-0.45, -0.15)),
  part('relay-1', 'relay_1ch', 'Relay', T(-0.15, -0.18)),
  part('bb-1', 'breadboard_170', 'Mini breadboard', T(0.32, 0.2)),
  part('r-top', 'resistor', 'R1 1k', T(0.26, 0.14), { resistance: 1000 }),
  part('r-bottom', 'resistor', 'R2 2k', T(0.38, 0.14), { resistance: 2000 }),
]
doc.wires = [
  // 5 V TX into a 3.3 V RX: 1 kΩ / 2 kΩ divider on a mini breadboard (one wire end per hole).
  wire('uno-1', 'D1', 'bb-1', 'a3', '#f59e0b'),
  wire('r-top', '1', 'bb-1', 'b3', '#f59e0b'),
  wire('r-top', '2', 'bb-1', 'b8', '#f59e0b'),
  wire('esp-1', 'RX2', 'bb-1', 'a8', '#f59e0b'),
  wire('r-bottom', '1', 'bb-1', 'c8', '#f59e0b'),
  wire('r-bottom', '2', 'bb-1', 'b13', '#111827'),
  wire('esp-1', 'GND_1', 'bb-1', 'a13', '#111827'),
  wire('uno-1', 'GND_1', 'esp-1', 'GND_2', '#111827'),
  wire('pico-1', 'GP0', 'pi-1', 'GPIO15', '#f59e0b'),
  wire('pico-1', 'GND_1', 'pi-1', 'GND_2', '#111827'),
  wire('pi-1', 'GPIO2', 'btn-1', '1', '#3b82f6'),
  wire('btn-1', '3', 'pi-1', 'GND_1', '#111827'),
  wire('pi-1', '5V_1', 'relay-1', 'VCC', '#ef4444'),
  wire('pi-1', 'GND_3', 'relay-1', 'GND', '#111827'),
  wire('pi-1', 'GPIO17', 'relay-1', 'IN', '#22c55e'),
]
doc.devices = [
  { id: 'dev-esp', partInstanceId: 'esp-1', language: 'arduino', mainFile: 'esp-1/sketch.ino' },
  { id: 'dev-uno', partInstanceId: 'uno-1', language: 'arduino', mainFile: 'uno-1/sketch.ino' },
  { id: 'dev-pico', partInstanceId: 'pico-1', language: 'arduino', mainFile: 'pico-1/sketch.ino' },
  { id: 'dev-pi', partInstanceId: 'pi-1', language: 'python', mainFile: 'pi-1/main.py' },
]
doc.files = [
  { path: 'esp-1/sketch.ino', content: read('esp32-gateway/esp32-gateway.ino') },
  { path: 'uno-1/sketch.ino', content: read('uno-sensor/uno-sensor.ino') },
  { path: 'pico-1/sketch.ino', content: read('pico-sensor/pico-sensor.ino') },
  { path: 'pi-1/main.py', content: PI_MAIN },
]
doc.dashboard = {
  widgets: [
    { id: 'w-esp', type: 'gauge', x: 0, y: 0, w: 3, h: 3, title: 'ESP32 sensor', topic: 'home/esp32', field: 'raw', min: 0, max: 4095 },
    { id: 'w-uno', type: 'value_tile', x: 3, y: 0, w: 3, h: 2, title: 'Uno A0', topic: 'home/uno', field: 'a0' },
    { id: 'w-pico', type: 'line_chart', x: 6, y: 0, w: 6, h: 3, title: 'Pico reading #', topic: 'home/pico', field: 'n', windowSec: 30 },
    { id: 'w-relay', type: 'switch', x: 3, y: 2, w: 3, h: 2, title: 'Relay', topic: 'home/relay', publishTopic: 'home/relay/set', onPayload: 'ON', offPayload: 'OFF' },
  ],
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, pf.serializeProject(doc))
console.log('wrote', out)
