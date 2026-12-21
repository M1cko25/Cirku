// @vitest-environment node
import { createHash } from 'node:crypto'
import type { NeoPixelVisualState, ServoVisualState } from '@cirku/parts/sdk'
import { httpRequest, type HttpResult } from '@cirku/sim-core'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectDocument } from '@cirku/project-format'
import {
  buildTemplate,
  disposeTemplateRuns,
  startTemplate,
  templateConfig,
  type TemplateRun,
} from './templateHarness'

/*
 * Phase 9 exit gate, headless: one `it` per item, each run on the starter template of that name
 * (9.16), through the session core the sim worker runs. The cameras get their pictures from the
 * deterministic test pattern (WebGL is not available here, the app renders the 3D scene instead,
 * ADR-095/096). The Pi runs Pyodide and downloads OpenCV from the CDN on first use (cached after),
 * hence the long timeouts.
 */

afterEach(disposeTemplateRuns)

// ------------------------------------------------------------------ helpers

/** An HTTP client (the "virtual browser") on the session's network: GET and collect the bytes. */
function browserGet(run: TemplateRun, ip: string, path: string) {
  const chunks: Buffer[] = []
  run.core.network!.net.connectTcp('browser', ip, 80, {
    onOpen: (c) =>
      c.send(new TextEncoder().encode(`GET ${path} HTTP/1.1\r\nHost: cam\r\n\r\n`), 40),
    onData: (d) => chunks.push(Buffer.from(d as Uint8Array)),
  })
  return () => Buffer.concat(chunks)
}

function mjpegFrames(body: Buffer): Buffer[] {
  const frames: Buffer[] = []
  let at = body.indexOf('--frame\r\n')
  while (at >= 0) {
    const headEnd = body.indexOf('\r\n\r\n', at)
    if (headEnd < 0) break
    const len = Number(
      /Content-Length: (\d+)/.exec(body.subarray(at, headEnd).toString())?.[1] ?? 0,
    )
    if (headEnd + 4 + len > body.length) break
    frames.push(body.subarray(headEnd + 4, headEnd + 4 + len))
    at = body.indexOf('--frame\r\n', headEnd + 4 + len)
  }
  return frames
}

function routerLogin(doc: ProjectDocument): { ssid: string; password: string } {
  const router = doc.parts.find((p) => p.partId === 'wifi_router')!
  return {
    ssid: String(router.properties.ssid),
    password: String(router.properties.password ?? ''),
  }
}

// ------------------------------------------------------------------ 1. ESP32-CAM

describe('Phase 9 exit gate', () => {
  const streamFrames = async (seed: number) => {
    const doc = buildTemplate('esp32-cam-stream')
    const run = await startTemplate(templateConfig(doc, { 'cam-1': 'esp32-cam-stream.wasm' }, seed))
    let ip = ''
    for (let i = 0; i < 40 && !ip; i++) {
      run.step(100)
      ip = /http:\/\/(\d+\.\d+\.\d+\.\d+)/.exec(run.serial('cam-1'))?.[1] ?? ''
    }
    expect(ip, run.serial('cam-1')).not.toBe('')
    const net = run.core.network!.net
    const { ssid, password } = routerLogin(doc)
    net.addStation({ id: 'browser', position: [1, 1, 0] })
    net.wifiBegin('browser', ssid, password)
    run.step(800)
    const body = browserGet(run, ip, '/stream')
    run.step(2000)
    return { frames: mjpegFrames(body()), head: body().toString('latin1', 0, 200) }
  }

  it('ESP32-CAM streams the room: valid JPEGs, the same seed gives the same hash', async () => {
    const a = await streamFrames(21)
    expect(a.head).toContain('HTTP/1.1 200')
    expect(a.head).toContain('multipart/x-mixed-replace; boundary=frame')
    expect(a.frames.length).toBeGreaterThanOrEqual(5)
    for (const f of a.frames) {
      expect([f[0], f[1]]).toEqual([0xff, 0xd8])
      expect([f[f.length - 2], f[f.length - 1]]).toEqual([0xff, 0xd9])
    }
    expect(await sharp(a.frames[0]!).metadata()).toMatchObject({ width: 320, height: 240 })

    const hash = (frames: Buffer[]) =>
      frames.map((f) => createHash('sha256').update(f).digest('hex'))
    const b = await streamFrames(21)
    expect(hash(b.frames)).toEqual(hash(a.frames))
    expect(hash((await streamFrames(22)).frames)).not.toEqual(hash(a.frames))
  }, 300_000)

  // ---------------------------------------------------------------- 2. Pi OpenCV

  it('Pi OpenCV detects the walking person', async () => {
    const doc = buildTemplate('pi-camera-motion')
    const run = await startTemplate(templateConfig(doc))
    run.step(17_000)
    const out = run.serial('pi-1')
    expect(out).toContain('camera ready (240, 320, 3)')
    const xs = [...out.matchAll(/MOTION person at x=(\d+)/g)].map((m) => Number(m[1]))
    expect(xs.length).toBeGreaterThanOrEqual(10)
    expect(xs[xs.length - 1]).toBeGreaterThan(xs[0]! + 40) // the person walks left to right
    expect(run.core.cameraHub.sourceInfo()).toMatchObject([
      { cameraId: 'cam-1', kind: 'scene', deterministic: true },
    ])
  }, 240_000)

  // ---------------------------------------------------------------- 3. half adder

  it('the half adder truth table holds', async () => {
    const doc = buildTemplate('half-adder')
    const run = await startTemplate(templateConfig(doc))
    const rows: string[] = []
    for (const [a, b] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ] as const) {
      run.core.setButtonPressed('btn-a', a)
      run.core.setButtonPressed('btn-b', b)
      run.step(100)
      const lit = (id: string) => (run.leds()[id] ?? 0) > 0
      const sum = lit('led-sum')
      const carry = lit('led-carry')
      expect(sum, `sum for A=${+a} B=${+b}`).toBe(a !== b)
      expect(carry, `carry for A=${+a} B=${+b}`).toBe(a && b)
      rows.push(`${+a}${+b}->${+sum}${+carry}`)
    }
    expect(rows).toEqual(['00->00', '10->10', '01->10', '11->01'])
  }, 60_000)

  // ---------------------------------------------------------------- 4. Ethernet web page

  it('the stacked Uno + Ethernet + sensor shield web page shows the DHT22 reading', async () => {
    const doc = buildTemplate('ethernet-dht-server')
    expect(doc.environment.temperatureC).toBe(23)
    const run = await startTemplate(templateConfig(doc, { 'uno-1': 'ethernet-dht-uno.hex' }))
    run.step(6000, undefined, 100)
    expect(run.serial('uno-1')).toMatch(/IP 192\.168\.\d+\.\d+/)
    const station = run.network()?.stations.find((s) => s.id === 'eth-1')
    expect(station).toMatchObject({ status: 'connected', wired: true })
    let result: HttpResult | null = null
    httpRequest(
      run.core.network!.net,
      'api.cirku.local',
      { method: 'GET', url: `http://${station!.ip}/` },
      (r) => {
        result = r
      },
    )
    run.step(1000, undefined, 100)
    const res = result as HttpResult | null
    expect(res?.ok).toBe(true)
    if (!res?.ok) return
    const page = res.response.body
    const temp = Number(/Temperature: (-?[\d.]+) C/.exec(page)?.[1])
    const hum = Number(/Humidity: ([\d.]+) %/.exec(page)?.[1])
    // the page carries the DHT22's reading (room 23 C / 45 %), the same one the sketch printed
    expect(temp).toBeGreaterThan(22)
    expect(temp).toBeLessThan(24)
    expect(hum).toBeGreaterThan(43)
    expect(hum).toBeLessThan(47)
    const printed = [...run.serial('uno-1').matchAll(/temp (-?[\d.]+)/g)].map((m) => Number(m[1]))
    expect(printed[printed.length - 1]).toBe(temp)
  }, 120_000)

  // ---------------------------------------------------------------- 5. Sense HAT

  it('the Sense HAT reads the room temperature and shows it on the LED matrix', async () => {
    const doc = buildTemplate('sense-hat-weather')
    const run = await startTemplate(templateConfig(doc))
    const GLYPH: Record<string, string> = { '2': '4261514946', '3': '2141454b31' }
    const mask = (digit: string): string => {
      const cols = GLYPH[digit]!.match(/../g)!.map((h) => parseInt(h, 16))
      let m = ''
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const gx = x - 2
          m += gx >= 0 && gx < 5 && y < 7 && (cols[gx]! >> y) & 1 ? '#' : '.'
        }
      }
      return m
    }
    const seen = new Set<string>()
    run.step(4000, (r) => {
      const v = r.visual<NeoPixelVisualState>('sense-1')
      if (!v) return
      let m = ''
      for (let i = 0; i < 64; i++) m += v.pixelsRgb[i * 3]! > 0 ? '#' : '.'
      seen.add(m)
    })
    expect(run.serial('pi-1')).toContain('Room temperature: 23 C')
    // "23": the matrix showed a 2 and then a 3
    expect(seen.has(mask('2'))).toBe(true)
    expect(seen.has(mask('3'))).toBe(true)
  }, 180_000)

  // ---------------------------------------------------------------- 6. ESP32 base servo

  it('the ESP32 base servo moves (12 V on the base, servo on the D4 header)', async () => {
    const doc = buildTemplate('esp32-base-pump')
    const run = await startTemplate(templateConfig(doc, { 'esp-1': 'esp32-pump-servo.wasm' }))
    const angles: number[] = []
    run.step(5000, (r) =>
      angles.push(r.visual<ServoVisualState>('servo-1')?.angleDeg ?? Number.NaN),
    )
    expect(Math.min(...angles)).toBeLessThan(25)
    expect(Math.max(...angles)).toBeGreaterThan(155)
    // without 12 V on the base the board and the servo stay dead
    const dead = buildTemplate('esp32-base-pump')
    dead.wires = dead.wires.filter((w) => w.from.partInstanceId !== 'psu-1')
    const off = await startTemplate(templateConfig(dead, { 'esp-1': 'esp32-pump-servo.wasm' }))
    const restAngles: number[] = []
    off.step(2000, (r) =>
      restAngles.push(r.visual<ServoVisualState>('servo-1')?.angleDeg ?? Number.NaN),
    )
    expect(Math.max(...restAngles) - Math.min(...restAngles)).toBeLessThan(1)
  }, 120_000)
})
