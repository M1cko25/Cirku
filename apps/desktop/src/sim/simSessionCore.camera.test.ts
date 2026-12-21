// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * 9.1 / 9.3 exit gate through the session core (headless): an ESP32-CAM mounted on its USB base runs
 * real sketches compiled through the HAL with Zig. The pictures come from the deterministic test
 * pattern (`TestPatternSource`): WebGL is not available here, the app renders the 3D scene instead
 * (ADR-095). Frames reach an HTTP client over the virtual network as valid JPEGs of the set size,
 * the same seed gives the same frame hashes, and a photo saved with SD_MMC reads back.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'esp32-cam')
const fixture = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)))

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
    ...extra,
  } as PartInstance
}

function camOnBase(): PartInstance[] {
  const offer = findMountOffer('base_esp32cam_mb', 'esp32cam_mb', partCatalog)!
  return [
    part('base', 'base_esp32cam_mb'),
    part('cam', 'esp32_cam', {
      transform: mountedTransform({ transform: IDENTITY_TRANSFORM }, offer),
      mount: { hostId: 'base', header: 'esp32cam_mb' },
    }),
    part('router', 'wifi_router'),
  ]
}

function config(wasm: Uint8Array, seed: number, parts = camOnBase()): SimSessionConfig {
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed,
    parts,
    wires: [],
    contacts: [],
    manifests,
    boards: [{ id: 'cam', partId: 'esp32_cam', mcu: 'esp32-hal', hex: '', wasm }],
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

function start(cfg: SimSessionConfig): SimSessionCore {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  return core
}

/** An HTTP client (the "virtual browser") on the session's network: GET and collect the bytes. */
function browserGet(core: SimSessionCore, ip: string, path: string) {
  const net = core.network!.net
  const chunks: Buffer[] = []
  net.connectTcp('browser', ip, 80, {
    onOpen: (c) =>
      c.send(new TextEncoder().encode(`GET ${path} HTTP/1.1\r\nHost: cam\r\n\r\n`), 40),
    onData: (d) => chunks.push(Buffer.from(d as Uint8Array)),
  })
  return () => Buffer.concat(chunks)
}

function joinBrowser(core: SimSessionCore) {
  const net = core.network!.net
  net.addStation({ id: 'browser', position: [1, 1, 0] })
  net.wifiBegin('browser', 'Cirku', '')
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

function bootText(core: SimSessionCore): string {
  const snap = core.takeSnapshot()
  return (snap.uart ?? []).map((u) => new TextDecoder().decode(Uint8Array.from(u.bytes))).join('')
}

describe('ESP32-CAM on its base: streams, saves, repeats (9.1 / 9.3 exit gate)', () => {
  const streamHashes = (seed: number) => {
    const core = start(config(fixture('stream.wasm'), seed))
    let text = ''
    let ip = ''
    for (let i = 0; i < 40 && !ip; i++) {
      core.stepSlices(100)
      text += bootText(core)
      ip = /http:\/\/(\d+\.\d+\.\d+\.\d+)/.exec(text)?.[1] ?? ''
    }
    expect(ip).not.toBe('')
    joinBrowser(core)
    core.stepSlices(800)
    const body = browserGet(core, ip, '/stream')
    core.stepSlices(2000)
    return { frames: mjpegFrames(body()), core, head: body().toString('latin1', 0, 200) }
  }

  it('MJPEG frames arrive at an HTTP client as valid JPEGs of the set size', async () => {
    const { frames, head, core } = streamHashes(4)
    expect(head).toContain('HTTP/1.1 200')
    expect(head).toContain('multipart/x-mixed-replace; boundary=frame')
    expect(frames.length).toBeGreaterThanOrEqual(5)
    for (const f of frames) {
      expect([f[0], f[1]]).toEqual([0xff, 0xd8])
      expect([f[f.length - 2], f[f.length - 1]]).toEqual([0xff, 0xd9])
    }
    expect(await sharp(frames[0]!).metadata()).toMatchObject({ width: 320, height: 240 })
    expect(core.cameraOf('cam')!.frames.length).toBeGreaterThanOrEqual(frames.length)
  }, 120_000)

  it('two runs with the same seed give the same frame hashes', () => {
    const hash = (frames: Buffer[]) =>
      frames.map((f) => createHash('sha256').update(f).digest('hex'))
    const a = hash(streamHashes(21).frames)
    const b = hash(streamHashes(21).frames)
    expect(a.length).toBeGreaterThanOrEqual(5)
    expect(b).toEqual(a)
    expect(hash(streamHashes(22).frames)).not.toEqual(a)
  }, 180_000)

  it('a photo saved with SD_MMC reads back as the same JPEG (and the card is per run)', async () => {
    const core = start(config(fixture('photo-sd.wasm'), 6))
    core.stepSlices(1500)
    const out = bootText(core)
    expect(out).toContain('frame 320x240')
    expect(out).toMatch(/readback size=\d+ head=ffd8 rest=\d+ same=1/)
    expect(out).toContain('one\r\ntwo')
    expect(out).toContain('exists=1')
    expect(out).toMatch(/listed a\.jpg \d+/)
    expect(out).toContain('after remove=0')
    // the sketch removed the photo again; the log is still on the card, read from the run's card
    expect(new TextDecoder().decode(core.sdCard.read('/log.txt')!)).toBe('one\r\ntwo\r\n')
    expect(core.sdCard.exists('/photos/a.jpg')).toBe(false)
    // a second run starts with an empty card
    const other = start(config(fixture('photo-sd.wasm'), 6))
    expect(other.sdCard.exists('/log.txt')).toBe(false)
  }, 120_000)

  it('the saved photo is the QVGA picture the firmware set, flipped by set_vflip', async () => {
    const core = start(config(fixture('photo-sd.wasm'), 6))
    core.stepSlices(1500)
    expect(core.cameraOf('cam')!.frames[0]).toMatchObject({ width: 320, height: 240 })
    const jpeg = core.sdCard.read('/photos/keep.jpg')!
    const { data, info } = await sharp(Buffer.from(jpeg))
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 320, height: 240 })
    // The test pattern draws a dark frame-counter bar in its bottom 6 % rows (the ceiling is above
    // it, lit by the time of day); set_vflip puts the bar on top and the ceiling at the bottom.
    const mean = (from: number, to: number) => {
      let s = 0
      for (let y = from; y < to; y++) for (let x = 0; x < 320; x++) s += data[y * 320 + x]!
      return s / ((to - from) * 320)
    }
    expect(mean(0, 8)).toBeLessThan(mean(232, 240) - 15)
  }, 120_000)
})
