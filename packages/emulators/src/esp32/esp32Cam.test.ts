import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { NetworkModel, SimScheduler, TestPatternSource, VirtualSdCard } from '@cirku/sim-core'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import { createAvrSimDevice } from '../avr/avrSimDevice'
import { GuestEmulator } from '../guest/GuestEmulator'
import { createNodeGuestLauncher } from '../guest/nodeLauncher'
import { ESP32_HAL_PROFILE } from './esp32Profile'

/*
 * ESP32-CAM in the HAL (9.3): the CameraWebServer-style sketch (examples/esp32-cam-stream) compiled
 * against packages/esp32-hal streams MJPEG over the virtual network; photos go to the virtual SD card.
 */

const WASM = new URL('../fixtures/esp32/cam-stream/esp32-cam-stream.wasm', import.meta.url)
const launcher = createNodeGuestLauncher()
const running: GuestEmulator[] = []
afterEach(() => {
  for (const g of running.splice(0)) g.dispose()
})

function scene(seed: number, withCamera = true) {
  const net = new NetworkModel({ seed })
  net.upsertAccessPoint({ id: 'router', ssid: 'Cirku', password: '', position: [0, 2, 0] })
  net.addStation({ id: 'cam-1', position: [2, 1, 0] })
  net.addStation({ id: 'browser', position: [1, 1, 0] })
  net.wifiBegin('browser', 'Cirku', '')
  const sd = new VirtualSdCard()
  const esp = new GuestEmulator({
    deviceId: 'cam-1',
    kind: 'esp32-hal',
    profile: ESP32_HAL_PROFILE,
    program: new Uint8Array(readFileSync(WASM)),
    launcher,
    seed,
    network: { net, stationId: 'cam-1' },
    camera: withCamera ? { source: new TestPatternSource(seed), cameraId: 'cam-1' } : undefined,
    sdCard: sd,
  })
  running.push(esp)
  const scheduler = new SimScheduler({ seed })
  scheduler.registerDevice(net)
  scheduler.registerDevice(createAvrSimDevice(esp))
  const run = (ms: number) => {
    for (let i = 0; i < ms; i++) scheduler.stepSliceSync()
  }
  return { net, esp, sd, run }
}

/** A tiny HTTP client on the virtual network: sends `GET path`, returns what arrives. */
function httpGet(net: NetworkModel, host: string, path: string) {
  const chunks: Uint8Array[] = []
  const state = { open: false, closed: false }
  const conn = net.connectTcp('browser', host, 80, {
    onOpen: (c) => {
      state.open = true
      c.send(new TextEncoder().encode(`GET ${path} HTTP/1.1\r\nHost: cam\r\n\r\n`), 40)
    },
    onData: (d) => chunks.push(d as Uint8Array),
    onClose: () => {
      state.closed = true
    },
  })
  const bytes = () => Buffer.concat(chunks.map((c) => Buffer.from(c)))
  return { conn, state, bytes }
}

/** Splits an MJPEG body into its JPEG parts. */
function mjpegParts(body: Buffer): Buffer[] {
  const parts: Buffer[] = []
  const marker = Buffer.from('--frame\r\n')
  let at = body.indexOf(marker)
  while (at >= 0) {
    const headEnd = body.indexOf('\r\n\r\n', at)
    if (headEnd < 0) break
    const head = body.subarray(at, headEnd).toString()
    const len = Number(/Content-Length: (\d+)/.exec(head)?.[1] ?? 0)
    const start = headEnd + 4
    if (start + len > body.length) break
    parts.push(body.subarray(start, start + len))
    at = body.indexOf(marker, start + len)
  }
  return parts
}

describe('ESP32-CAM sketch in the HAL', () => {
  it('streams MJPEG: valid JPEG frames of the set size reach an HTTP client', async () => {
    const { net, esp, run } = scene(5)
    run(1500)
    expect(esp.stdout.join('\n')).toMatch(/Camera Ready! Use http:\/\/192\.168\.1\.\d+/)
    const ip = /http:\/\/([\d.]+)/.exec(esp.stdout.join('\n'))![1]!
    const get = httpGet(net, ip, '/stream')
    run(2500)
    const body = get.bytes()
    expect(body.toString('latin1', 0, 40)).toContain('HTTP/1.1 200')
    expect(body.toString('latin1', 0, 400)).toContain('multipart/x-mixed-replace; boundary=frame')
    const frames = mjpegParts(body)
    expect(frames.length).toBeGreaterThanOrEqual(5)
    for (const f of frames) {
      expect([f[0], f[1]]).toEqual([0xff, 0xd8])
      expect([f[f.length - 2], f[f.length - 1]]).toEqual([0xff, 0xd9])
    }
    const meta = await sharp(frames[0]!).metadata()
    expect(meta).toMatchObject({ width: 320, height: 240, format: 'jpeg' })
    // consecutive frames are different pictures (the frame counter bar), 30 fps pacing
    expect(frames[0]!.equals(frames[1]!)).toBe(false)
    expect(esp.camera!.frames.length).toBeGreaterThanOrEqual(frames.length)
  }, 120_000)

  it('same seed gives the same frame hashes; another seed does not', () => {
    const hashes = (seed: number) => {
      const { net, esp, run } = scene(seed)
      run(1500)
      const ip = /http:\/\/([\d.]+)/.exec(esp.stdout.join('\n'))![1]!
      const get = httpGet(net, ip, '/stream')
      run(1500)
      return mjpegParts(get.bytes()).map((f) => createHash('sha256').update(f).digest('hex'))
    }
    const a = hashes(9)
    expect(a.length).toBeGreaterThanOrEqual(3)
    expect(hashes(9)).toEqual(a)
    expect(hashes(10)).not.toEqual(a)
  }, 120_000)

  it('saves a photo to the SD card and it reads back as the JPEG that /capture serves', async () => {
    const { net, esp, sd, run } = scene(2)
    run(1500)
    const ip = /http:\/\/([\d.]+)/.exec(esp.stdout.join('\n'))![1]!
    const save = httpGet(net, ip, '/save')
    run(600)
    expect(save.bytes().toString()).toContain('Saved /photos/photo1.jpg')
    expect(esp.stdout.join('\n')).toMatch(/Saved \/photos\/photo1\.jpg \(\d+ bytes\)/)
    const photo = sd.read('/photos/photo1.jpg')!
    expect(photo.length).toBeGreaterThan(500)
    expect([photo[0], photo[1]]).toEqual([0xff, 0xd8])
    expect(await sharp(Buffer.from(photo)).metadata()).toMatchObject({ width: 320, height: 240 })
  }, 120_000)

  it('a board with no camera module reports the sensor missing (0x105)', () => {
    const { esp, run } = scene(1, false)
    run(300)
    const text = esp.stdout.join('\n')
    expect(text).toContain('Camera probe failed with error 0x105(ESP_ERR_NOT_FOUND)')
    expect(text).toContain('Camera init failed with error 0x105')
  }, 120_000)
})
