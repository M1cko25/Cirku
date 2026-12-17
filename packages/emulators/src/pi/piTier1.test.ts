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
import { PI_TIER1_PROFILE } from './piProfile'

/*
 * Raspberry Pi Tier 1 (steps 5.8 and 5.11): Python on Pyodide in its own worker, in lockstep with
 * the simulation. Pyodide takes a few seconds of wall time to start, hence the long timeouts.
 */

const launcher = createNodeGuestLauncher()
const running: GuestEmulator[] = []

function makePi(
  program: string,
  extra: Partial<ConstructorParameters<typeof GuestEmulator>[0]> = {},
) {
  const pi = new GuestEmulator({
    deviceId: 'pi-1',
    kind: 'pi',
    profile: PI_TIER1_PROFILE,
    program,
    launcher,
    seed: 7,
    ...extra,
  })
  running.push(pi)
  const scheduler = new SimScheduler({ seed: 7 })
  scheduler.registerDevice(createAvrSimDevice(pi))
  const events: SimEvent[] = []
  scheduler.bus.onAny((e) => events.push(e))
  const run = (ms: number) => {
    for (let i = 0; i < ms; i++) scheduler.stepSliceSync()
  }
  const pinTimes = (pin: string) =>
    events
      .filter(
        (e): e is Extract<SimEvent, { type: 'pin:change' }> =>
          e.type === 'pin:change' && e.pinId === pin,
      )
      .map((e) => [Number(e.timeNs) / 1e6, e.level] as const)
  return { pi, scheduler, events, run, pinTimes }
}

afterEach(() => {
  for (const pi of running.splice(0)) pi.dispose()
})

describe('Raspberry Pi Tier 1 (Pyodide)', () => {
  it('gpiozero: LED blinks in the background and a button press runs when_pressed', () => {
    const { pi, run, pinTimes } = makePi(`
from gpiozero import LED, Button
from signal import pause

led = LED(17)
button = Button(2)
presses = 0

def pressed():
    global presses
    presses += 1
    print("pressed", presses)

button.when_pressed = pressed
button.when_released = lambda: print("released")
led.blink(on_time=0.5, off_time=0.5)
pause()
`)
    run(1200)
    pi.setPin('GPIO2', false) // pressed (Button has a pull-up; pressing pulls it to GND)
    run(200)
    pi.setPin('GPIO2', true)
    run(1600)
    expect(pi.exited).toBeNull()
    const led = pinTimes('GPIO17').filter(([, level]) => level !== null)
    // on at 0, off at 0.5 s, on at 1 s, ... (gpiozero's LED starts off, then blink turns it on).
    const highs = led.filter(([, level]) => level === true).map(([t]) => Math.round(t))
    expect(highs.slice(0, 3)).toEqual([0, 1000, 2000])
    const text = pi.stdout.join('\n')
    expect(text).toContain('pressed 1')
    expect(text).toContain('released')
  }, 120_000)

  it('RPi.GPIO: BOARD numbering, outputs, inputs with pulls and add_event_detect', () => {
    const { pi, run, pinTimes } = makePi(`
import RPi.GPIO as GPIO
import time

GPIO.setmode(GPIO.BOARD)
GPIO.setup(11, GPIO.OUT)          # GPIO17
GPIO.setup(13, GPIO.IN, pull_up_down=GPIO.PUD_UP)    # GPIO27
GPIO.setup(15, GPIO.IN, pull_up_down=GPIO.PUD_DOWN)  # GPIO22
print("pulls", GPIO.input(13), GPIO.input(15))
edges = []
GPIO.add_event_detect(13, GPIO.FALLING, callback=lambda ch: edges.append((ch, round(time.monotonic(), 3))), bouncetime=50)
for i in range(4):
    GPIO.output(11, i % 2 == 0)
    time.sleep(0.25)
print("edges", edges)
try:
    GPIO.output(13, 1)
except RuntimeError as e:
    print("error:", e)
GPIO.cleanup()
`)
    run(400)
    pi.setPin('GPIO27', false)
    run(10)
    pi.setPin('GPIO27', true)
    run(10)
    pi.setPin('GPIO27', false) // bounce inside 50 ms: ignored
    run(800)
    expect(pi.exited).toEqual({ code: 0, error: undefined })
    const text = pi.stdout.join('\n')
    expect(text).toContain('pulls 1 0')
    expect(text).toContain('edges [(13, 0.4)]')
    expect(text).toContain('error: The GPIO channel has not been set up as an OUTPUT')
    const out = pinTimes('GPIO17').map(([t, level]) => `${Math.round(t)}:${String(level)}`)
    expect(out).toEqual(['0:false', '0:true', '250:false', '500:true', '750:false', '1000:null'])
  }, 120_000)

  it('smbus2 talks to I2C parts; serial reads what the circuit sends', () => {
    const { pi, run } = makePi(`
from smbus2 import SMBus
import serial, time
with SMBus(1) as bus:
    bus.write_byte_data(0x48, 0x01, 0x60)
    print("temp", bus.read_i2c_block_data(0x48, 0x00, 2))
    try:
        bus.read_byte(0x50)
    except OSError as e:
        print("nack", e.errno)
port = serial.Serial("/dev/serial0", 9600, timeout=1)
port.write(b"AT\\r\\n")
print("got", port.readline())
`)
    const writes: number[][] = []
    pi.registerI2cDevice(0x48, {
      onWrite: (data) => writes.push(Array.from(data)),
      onRead: () => 0x19,
    })
    run(5)
    for (const b of Array.from(new TextEncoder().encode('OK\r\n'))) pi.sendUart(b, 1)
    run(1000)
    expect(pi.exited?.code).toBe(0)
    const text = pi.stdout.join('\n')
    expect(text).toContain('temp [25, 25]')
    expect(text).toContain('nack 121')
    expect(text).toContain("got b'OK\\r\\n'")
    expect(writes).toEqual([[1, 0x60], [0]])
  }, 120_000)

  it('reports Python errors with a traceback and exit code 1', () => {
    const { pi, run } = makePi(`
import time
time.sleep(0.01)
def f():
    return 1 / 0
f()
`)
    run(50)
    expect(pi.exited?.code).toBe(1)
    expect(pi.exited?.error).toBe('ZeroDivisionError: division by zero')
    const text = pi.stdout.join('\n')
    expect(text).toContain('Traceback (most recent call last)')
    expect(text).toContain('File "main.py", line 5, in f')
  }, 120_000)

  it('is deterministic: same seed, same events and same random numbers', () => {
    const program = `
import random, time
from gpiozero import LED
led = LED(5)
print(time.time(), random.random())
for i in range(6):
    led.toggle()
    time.sleep(random.uniform(0.01, 0.05))
`
    const digest = () => {
      const { pi, events, run } = makePi(program)
      run(400)
      return JSON.stringify([pi.stdout, events.map((e) => `${e.type}:${e.timeNs}`)])
    }
    const a = digest()
    expect(digest()).toBe(a)
    expect(a).toContain('1767225600')
  }, 120_000)
})

describe('Raspberry Pi networking (paho-mqtt, requests, sockets)', () => {
  function networked(program: string) {
    const net = new NetworkModel({ seed: 7 })
    const broker = new MqttBroker(net)
    const http = new HttpMockServer(net)
    net.upsertAccessPoint({ id: 'router', ssid: 'Home', password: 'secret', position: [0, 2, 0] })
    net.addStation({ id: 'pi-1', position: [3, 1, 0] })
    const env = makePi(program, {
      network: { net, stationId: 'pi-1', autoConnect: { ssid: 'Home', password: 'secret' } },
    })
    // The network and broker run before the boards in every slice (priority -1000 / -900).
    env.scheduler.registerDevice(net)
    env.scheduler.registerDevice(broker)
    return { ...env, net, broker, http }
  }

  it('paho-mqtt: subscribes, receives, publishes (v2 callbacks, loop_start)', () => {
    const { pi, run, net, broker } = networked(`
import paho.mqtt.client as mqtt
import time

got = []
def on_connect(client, userdata, flags, reason_code, properties):
    print("connected", reason_code)
    client.subscribe("home/cmd")

def on_message(client, userdata, msg):
    got.append(msg.payload.decode())
    client.publish("home/ack", "ack:" + msg.payload.decode(), qos=1)

c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="pi-1")
c.on_connect = on_connect
c.on_message = on_message
c.connect("broker.cirku.local", 1883, 30)
c.loop_start()
while len(got) < 2:
    time.sleep(0.1)
c.publish("home/status", "done", retain=True)
time.sleep(0.2)
c.loop_stop()
c.disconnect()
print("got", got)
`)
    net.addStation({ id: 'phone', position: [1, 1, 0] })
    net.wifiBegin('phone', 'Home', 'secret')
    const phone = new MqttClient(net, 'phone')
    const acks: string[] = []
    phone.onMessage = (m) => acks.push(utf8Decode(m.payload))
    run(800)
    phone.connect({ clientId: 'phone' })
    run(200)
    phone.subscribe('home/ack', 1)
    run(300)
    phone.publish('home/cmd', 'on')
    run(300)
    phone.publish('home/cmd', 'off')
    run(1500)
    expect(pi.stdout.join('\n')).toContain('connected Success')
    expect(pi.stdout.join('\n')).toContain("got ['on', 'off']")
    expect(acks).toEqual(['ack:on', 'ack:off'])
    expect(utf8Decode(broker.retained('home/status')!.payload)).toBe('done')
    expect(pi.exited?.code).toBe(0)
  }, 120_000)

  it('paho-mqtt: loop_start reconnects after a router outage, like paho', () => {
    const { pi, run, net, broker } = networked(`
import paho.mqtt.client as mqtt
import time

def on_connect(client, userdata, flags, reason_code, properties):
    print("connected", reason_code)

c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="pi-1")
c.on_connect = on_connect
c.connect("broker.cirku.local", 1883, 30)
c.loop_start()
n = 0
while True:
    n += 1
    c.publish("home/n", str(n))
    time.sleep(0.5)
`)
    run(1500)
    net.setAccessPointEnabled('router', false)
    run(2000)
    const before = broker.topics().find((t) => t.topic === 'home/n')!
    const lastBefore = utf8Decode(before.payload)
    net.setAccessPointEnabled('router', true)
    run(4000)
    const after = utf8Decode(broker.topics().find((t) => t.topic === 'home/n')!.payload)
    expect(pi.stdout.join('\n').match(/connected Success/g)).toHaveLength(2)
    expect(Number(after)).toBeGreaterThan(Number(lastBefore))
  }, 120_000)

  it('requests: GET and POST to the HTTP mock; sockets: TCP echo', () => {
    const { pi, run, net, http } = networked(`
import requests, socket
r = requests.get("http://api.cirku.local/api/temp", params={"room": 1})
print(r.status_code, r.json()["c"])
r = requests.post("http://api.cirku.local/echo", json={"x": 1})
print("echo", r.status_code, r.text)
print(requests.get("http://api.cirku.local/missing").status_code)
s = socket.create_connection(("echo.cirku.local", 7))
s.sendall(b"ping")
print("tcp", s.recv(16))
s.close()
try:
    requests.get("http://nowhere.local/")
except requests.exceptions.ConnectionError as e:
    print("connection error")
`)
    http.setRoutes([{ method: 'GET', path: '/api/temp', body: '{"c": 21.5}' }])
    net.addHost('echo.cirku.local', '10.77.0.9')
    net.listenTcp('echo.cirku.local', 7, {
      onConnection: (conn) => ({ onData: (data, size) => conn.send(data, size) }),
    })
    run(3000)
    const text = pi.stdout.join('\n')
    expect(text).toContain('200 21.5')
    expect(text).toContain('echo 200 {"x": 1}')
    expect(text).toContain('404')
    expect(text).toContain("tcp b'ping'")
    expect(text).toContain('connection error')
    expect(pi.exited?.code).toBe(0)
  }, 120_000)
})
