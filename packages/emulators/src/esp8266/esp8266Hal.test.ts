import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MqttBroker,
  MqttClient,
  NetworkModel,
  SimScheduler,
  utf8Decode,
  type SimEvent,
} from '@cirku/sim-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createAvrSimDevice } from '../avr/avrSimDevice'
import { GuestEmulator } from '../guest/GuestEmulator'
import { createNodeGuestLauncher } from '../guest/nodeLauncher'
import { ESP8266_HAL_PROFILE } from './esp8266Profile'

/*
 * ESP8266 HAL (ADR-054): NodeMCU and ESP-01 sketches compiled with `build.mjs --esp8266` (Zig) and
 * run as guest boards. Skipped when no Zig is available (CIRKU_ZIG, the app's downloaded copy or
 * `zig` on PATH), like the other HAL tests that need a compiler.
 */

const BUILD_MJS = new URL('../../../esp32-hal/build.mjs', import.meta.url)

/** The app downloads Zig to %LOCALAPPDATA%/Cirku/zig (Windows) or the user's data dir. */
function findZig(): { exe: string; cache?: string } | null {
  const exeName = process.platform === 'win32' ? 'zig.exe' : 'zig'
  if (process.env.CIRKU_ZIG && existsSync(process.env.CIRKU_ZIG))
    return { exe: process.env.CIRKU_ZIG }
  const roots = [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Cirku', 'zig'),
    join(homedir(), '.local', 'share', 'Cirku', 'zig'),
  ].filter((r): r is string => !!r && existsSync(r))
  for (const root of roots) {
    for (const v of readdirSync(root)) {
      const exe = join(root, v, exeName)
      if (existsSync(exe)) return { exe, cache: join(root, 'cache') }
    }
  }
  try {
    execFileSync('zig', ['version'], { stdio: 'ignore' })
    return { exe: 'zig' }
  } catch {
    return null
  }
}

const zig = findZig()
const launcher = createNodeGuestLauncher()
const running: GuestEmulator[] = []
afterEach(() => {
  for (const g of running.splice(0)) g.dispose()
})

let work = ''
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'cirku-esp8266-'))
})
afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true })
})

async function compile(name: string, source: string): Promise<Uint8Array> {
  const { buildSketch } = (await import(BUILD_MJS.href)) as {
    buildSketch: (s: string, o: string, cc?: string, opts?: object) => void
  }
  const ino = join(work, `${name}.ino`)
  const out = join(work, `${name}.wasm`)
  writeFileSync(ino, source)
  const env = {
    ...process.env,
    ...(zig?.cache ? { ZIG_GLOBAL_CACHE_DIR: zig.cache, ZIG_LOCAL_CACHE_DIR: zig.cache } : {}),
  }
  const saved = process.env.CIRKU_ZIG
  if (zig) process.env.CIRKU_ZIG = zig.exe
  try {
    buildSketch(ino, out, undefined, { esp8266: true, env, stdio: 'pipe' })
  } finally {
    if (saved === undefined) delete process.env.CIRKU_ZIG
    else process.env.CIRKU_ZIG = saved
  }
  return new Uint8Array(readFileSync(out))
}

function scene(wasm: Uint8Array, seed = 5) {
  const net = new NetworkModel({ seed })
  const broker = new MqttBroker(net)
  net.upsertAccessPoint({ id: 'router', ssid: 'Home', password: 'secret', position: [0, 2, 0] })
  net.addStation({ id: 'esp', position: [3, 1, 0] })
  const esp = new GuestEmulator({
    deviceId: 'esp',
    kind: 'esp8266-hal',
    profile: ESP8266_HAL_PROFILE,
    program: wasm,
    launcher,
    seed,
    network: { net, stationId: 'esp' },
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
  return { net, esp, events, run }
}

const BLINK_D1 = `
#include <ESP8266WiFi.h>
void setup() {
  Serial.begin(115200);
  pinMode(D1, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.print("adc ");
  Serial.println(analogRead(A0));
}
void loop() {
  digitalWrite(D1, HIGH);
  delay(100);
  digitalWrite(D1, LOW);
  delay(100);
  digitalWrite(4, HIGH); // raw GPIO4 is D2
}
`

const ESP01_MQTT = `
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <PubSubClient.h>
WiFiClient net;
PubSubClient mqtt(net);
void setup() {
  Serial.begin(115200);
  pinMode(0, OUTPUT);
  WiFi.begin("Home", "secret");
  while (WiFi.status() != WL_CONNECTED) { delay(100); yield(); }
  Serial.println(WiFi.localIP());
  mqtt.setServer("broker.cirku.local", 1883);
}
void loop() {
  if (!mqtt.connected()) { mqtt.connect("esp01"); delay(100); return; }
  mqtt.publish("esp01/hello", "hi");
  mqtt.loop();
  delay(500);
}
`

describe.skipIf(!zig)('ESP8266 HAL sketches (WebAssembly guest, needs Zig)', () => {
  it('blinks D1 on a NodeMCU, reads the 10-bit ADC and drives raw GPIO numbers', async () => {
    const wasm = await compile('blink', BLINK_D1)
    const { esp, events, run } = scene(wasm)
    esp.setAdc(ESP8266_HAL_PROFILE.adcPins!.A0!, 1.65) // half scale
    run(450)
    expect(esp.exited).toBeNull()
    const d1 = events.filter(
      (e): e is Extract<SimEvent, { type: 'pin:change' }> =>
        e.type === 'pin:change' && e.pinId === 'GPIO5',
    )
    expect(d1.some((e) => e.level === true)).toBe(true)
    expect(d1.some((e) => e.level === false)).toBe(true)
    expect(esp.getPinState('D1')).toMatch(/^output_/)
    expect(esp.getPinState('D2')).toBe('output_high') // digitalWrite(4, HIGH)
    expect(esp.getPinState('LED_BUILTIN')).toBe('output_high') // active LOW: off
    expect(esp.stdout.join('\n')).toContain('adc 512')
  }, 180_000)

  it('publishes MQTT from an ESP-01', async () => {
    const wasm = await compile('esp01', ESP01_MQTT)
    const { net, esp, run } = scene(wasm)
    net.addStation({ id: 'phone', position: [1, 1, 0] })
    net.wifiBegin('phone', 'Home', 'secret')
    const phone = new MqttClient(net, 'phone')
    const got: string[] = []
    phone.onMessage = (m) => got.push(`${m.topic}=${utf8Decode(m.payload)}`)
    run(700)
    phone.connect({ clientId: 'phone' })
    run(100)
    phone.subscribe('esp01/hello')
    run(2000)
    expect(esp.exited).toBeNull()
    expect(esp.stdout.join('\n')).toMatch(/192\.168\.1\.\d+/)
    expect(got).toContain('esp01/hello=hi')
  }, 180_000)
})
