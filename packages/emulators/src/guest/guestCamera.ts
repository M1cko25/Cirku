import { OV2640, type CameraFrameSource, type CameraMode } from '@cirku/parts/camera'
import { encodeJpeg, jpegQualityFromEsp, type VirtualSdCard } from '@cirku/sim-core'
import { base64ToBytes, bytesToBase64 } from './base64'
import type { GuestMessage } from './channel'
import type { GuestOpResult } from './guestNet'

/**
 * Camera and SD card system calls of an ESP32 HAL guest (9.3, ADR-095): `esp_camera_init`,
 * `esp_camera_fb_get` and the `sensor_t` setters become `cam_*` calls, `SD_MMC` becomes `sd_*`.
 * The picture comes from a `CameraFrameSource` (the 3D scene in the app, a test pattern in
 * headless tests); this class owns what the sensor does with it: frame size, JPEG quality, flips,
 * frame timing, and the JPEG encode (host side, deterministic).
 */

/** esp-idf error codes the camera driver returns. */
export const ESP_OK = 0
export const ESP_ERR_INVALID_STATE = 0x103
export const ESP_ERR_NOT_FOUND = 0x105
export const ESP_ERR_NOT_SUPPORTED = 0x106

/** esp32-camera `pixformat_t`. */
const PIXFORMAT = { RGB565: 0, YUV422: 1, YUV420: 2, GRAYSCALE: 3, JPEG: 4, RGB888: 5 } as const

const MS = 1_000_000n
/** Time `esp_camera_init` takes on a real board (sensor probe, DMA setup). */
const INIT_NS = 250n * MS
/** Replies carry the frame as base64 in a 1 MiB JSON message; keep well under it. */
const MAX_FRAME_BYTES = 600_000

export interface GuestCameraBinding {
  readonly source: CameraFrameSource
  /** The camera part's id (used in frame requests). */
  readonly cameraId: string
  /** Sensor modes in `framesize_t` order; defaults to the OV2640's. */
  readonly modes?: readonly CameraMode[]
  /** Sensor id (`imx219`), reported to a Pi script as the camera model. */
  readonly sensorId?: string
}

interface SensorState {
  framesize: number
  quality: number
  vflip: boolean
  hmirror: boolean
  /** 0 none, 2 grayscale (the only special effect the simulated sensor applies). */
  effect: number
  pixformat: number
}

export interface CameraFrameLog {
  readonly index: number
  readonly timeNs: number
  readonly width: number
  readonly height: number
  readonly bytes: number
}

export class GuestCamera {
  readonly #binding: GuestCameraBinding
  readonly #modes: readonly CameraMode[]
  #ready = false
  #state: SensorState = {
    framesize: 8,
    quality: 12,
    vflip: false,
    hmirror: false,
    effect: 0,
    pixformat: 4,
  }
  #index = 0
  #lastNs = -1n
  /** Frames delivered to the firmware, for the Camera panel and tests. */
  readonly frames: CameraFrameLog[] = []

  constructor(binding: GuestCameraBinding) {
    this.#binding = binding
    this.#modes = binding.modes ?? OV2640.modes
  }

  get source(): CameraFrameSource {
    return this.#binding.source
  }

  get initialised(): boolean {
    return this.#ready
  }

  /** Current picture size the firmware asked for. */
  get size(): { width: number; height: number } {
    const m = this.#modes[this.#state.framesize]!
    return { width: m.width, height: m.height }
  }

  dispose(): void {
    this.#ready = false
    this.#lastNs = -1n
    this.#index = 0
  }

  handle(op: string, req: GuestMessage, guestNs: bigint): GuestOpResult | undefined {
    switch (op) {
      case 'cam_init':
        return this.#init(req)
      case 'cam_deinit':
        this.#ready = false
        return { kind: 'reply', reply: { err: ESP_OK } }
      case 'cam_set':
        return { kind: 'reply', reply: { err: this.#set(String(req.param), Number(req.value)) } }
      case 'cam_capture':
        return this.#capture(guestNs)
      default:
        return undefined
    }
  }

  #init(req: GuestMessage): GuestOpResult {
    if (this.#ready) return { kind: 'reply', reply: { err: ESP_ERR_INVALID_STATE } }
    const framesize = Number(req.framesize ?? 8)
    const pixformat = Number(req.pixformat ?? PIXFORMAT.JPEG)
    // The pins must be the AI-Thinker camera pins (checked by the HAL): a wrong map does not find the sensor.
    if (req.pinsOk === false) {
      return { kind: 'reply', reply: { err: ESP_ERR_NOT_FOUND }, costNs: INIT_NS }
    }
    if (!Number.isInteger(framesize) || framesize < 0 || framesize >= this.#modes.length) {
      return { kind: 'reply', reply: { err: ESP_ERR_NOT_SUPPORTED }, costNs: INIT_NS }
    }
    if (!Object.values(PIXFORMAT).includes(pixformat as never)) {
      return { kind: 'reply', reply: { err: ESP_ERR_NOT_SUPPORTED }, costNs: INIT_NS }
    }
    this.#state = {
      framesize,
      quality: Math.min(63, Math.max(0, Number(req.quality ?? 12))),
      vflip: false,
      hmirror: false,
      effect: 0,
      pixformat,
    }
    this.#ready = true
    this.#index = 0
    this.#lastNs = -1n
    return { kind: 'reply', reply: { err: ESP_OK }, costNs: INIT_NS }
  }

  #set(param: string, value: number): number {
    if (!this.#ready) return -1
    const s = this.#state
    switch (param) {
      case 'framesize':
        if (!Number.isInteger(value) || value < 0 || value >= this.#modes.length) return -1
        s.framesize = value
        return 0
      case 'quality':
        s.quality = Math.min(63, Math.max(0, Math.round(value)))
        return 0
      case 'vflip':
        s.vflip = value !== 0
        return 0
      case 'hmirror':
        s.hmirror = value !== 0
        return 0
      case 'special_effect':
        s.effect = value
        return 0
      default:
        return 0 // brightness, contrast, ... are accepted; the simulated sensor does not apply them
    }
  }

  /** `esp_camera_fb_get`: waits for the next frame (one frame period after the last), returns it as bytes. */
  #capture(guestNs: bigint): GuestOpResult {
    if (!this.#ready) return { kind: 'reply', reply: { len: -1 } }
    const mode = this.#modes[this.#state.framesize]!
    const periodNs = BigInt(Math.round(1e9 / mode.fps))
    const at = this.#lastNs < 0n ? guestNs + periodNs : this.#lastNs + periodNs
    const frameNs = at > guestNs ? at : guestNs
    this.#lastNs = frameNs
    const index = this.#index++
    let reply: GuestMessage
    try {
      reply = this.#render(mode, frameNs, index)
    } catch (err) {
      reply = { len: -1, error: err instanceof Error ? err.message : String(err) }
    }
    return {
      kind: 'block',
      poll: (limitNs) => (frameNs < limitNs ? { atNs: frameNs, reply } : null),
    }
  }

  #render(mode: CameraMode, frameNs: bigint, index: number): GuestMessage {
    const s = this.#state
    const image = this.#binding.source.capture({
      cameraId: this.#binding.cameraId,
      width: mode.width,
      height: mode.height,
      timeNs: Number(frameNs),
      index,
    })
    if (!image) return { len: 0 }
    let bytes: Uint8Array
    let format = s.pixformat
    if (image.kind === 'jpeg') {
      bytes = image.data
      format = PIXFORMAT.JPEG
    } else {
      bytes = this.#convert(image.data, image.width, image.height, mode, s)
    }
    if (bytes.length > MAX_FRAME_BYTES) throw new Error('frame too large')
    this.frames.push({
      index,
      timeNs: Number(frameNs),
      width: mode.width,
      height: mode.height,
      bytes: bytes.length,
    })
    return {
      len: bytes.length,
      width: mode.width,
      height: mode.height,
      format,
      index,
      timeNs: Number(frameNs),
      b64: bytesToBase64(bytes),
    }
  }

  #convert(
    rgba: Uint8Array | Uint8ClampedArray,
    w: number,
    h: number,
    mode: CameraMode,
    s: SensorState,
  ): Uint8Array {
    // A source that rendered another size (Low graphics) is resampled to the asked size first.
    let pixels = rgba
    if (w !== mode.width || h !== mode.height) {
      const out = new Uint8Array(mode.width * mode.height * 4)
      for (let y = 0; y < mode.height; y++) {
        const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / mode.height))
        for (let x = 0; x < mode.width; x++) {
          const sx = Math.min(w - 1, Math.floor(((x + 0.5) * w) / mode.width))
          out.set(rgba.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * mode.width + x) * 4)
        }
      }
      pixels = out
    }
    if (s.pixformat === PIXFORMAT.JPEG) {
      let quality = jpegQualityFromEsp(s.quality)
      for (;;) {
        const jpeg = encodeJpeg(pixels, mode.width, mode.height, {
          quality,
          flipV: s.vflip,
          flipH: s.hmirror,
          grayscale: s.effect === 2,
        })
        // A very detailed UXGA picture can outgrow the message: the sensor's JPEG engine has a
        // fixed buffer too, so lower the quality until it fits.
        if (jpeg.length <= MAX_FRAME_BYTES || quality <= 5) return jpeg
        quality = Math.max(5, quality - 15)
      }
    }
    const n = mode.width * mode.height
    const px = (x: number, y: number) => {
      const sx = s.hmirror ? mode.width - 1 - x : x
      const sy = s.vflip ? mode.height - 1 - y : y
      const i = (sy * mode.width + sx) * 4
      return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!] as const
    }
    if (s.pixformat === PIXFORMAT.GRAYSCALE) {
      const out = new Uint8Array(n)
      for (let y = 0; y < mode.height; y++) {
        for (let x = 0; x < mode.width; x++) {
          const [r, g, b] = px(x, y)
          out[y * mode.width + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
        }
      }
      return out
    }
    if (s.pixformat === PIXFORMAT.RGB888) {
      const out = new Uint8Array(n * 3)
      for (let y = 0; y < mode.height; y++) {
        for (let x = 0; x < mode.width; x++) {
          const [r, g, b] = px(x, y)
          const o = (y * mode.width + x) * 3
          out[o] = b // esp32-camera RGB888 is B, G, R in memory
          out[o + 1] = g
          out[o + 2] = r
        }
      }
      return out
    }
    // RGB565 (big-endian pairs, as the sensor delivers them); YUV formats are not supported.
    const out = new Uint8Array(n * 2)
    for (let y = 0; y < mode.height; y++) {
      for (let x = 0; x < mode.width; x++) {
        const [r, g, b] = px(x, y)
        const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
        const o = (y * mode.width + x) * 2
        out[o] = v >> 8
        out[o + 1] = v & 0xff
      }
    }
    return out
  }
}

/**
 * SD card system calls (`SD_MMC` / `SD`): a file handle table over the run's `VirtualSdCard`.
 * Files are read and written whole-buffer: a write handle collects bytes and stores them on
 * flush/close (and every write for append), a read handle reads from a copy.
 */
interface SdHandle {
  readonly path: string
  readonly mode: 'r' | 'w' | 'a'
  data: Uint8Array
  pos: number
  dirty: boolean
}

export class GuestSd {
  readonly #card: VirtualSdCard
  readonly #handles = new Map<number, SdHandle>()
  readonly #dirIters = new Map<number, { entries: string[]; i: number }>()
  #next = 1

  constructor(card: VirtualSdCard) {
    this.#card = card
  }

  dispose(): void {
    for (const id of [...this.#handles.keys()]) this.#close(id)
    this.#handles.clear()
    this.#dirIters.clear()
  }

  handle(op: string, req: GuestMessage): GuestOpResult | undefined {
    if (!op.startsWith('sd_')) return undefined
    const path = String(req.path ?? '')
    const reply = (r: GuestMessage): GuestOpResult => ({ kind: 'reply', reply: r })
    const card = this.#card
    switch (op) {
      case 'sd_begin':
        return reply({ ok: card.begin(), totalBytes: card.totalBytes })
      case 'sd_end':
        card.end()
        return reply({})
      case 'sd_info':
        return reply({ mounted: card.mounted, total: card.totalBytes, used: card.usedBytes })
      case 'sd_exists':
        return reply({ ok: card.exists(path) })
      case 'sd_remove':
        return reply({ ok: card.remove(path) })
      case 'sd_mkdir':
        return reply({ ok: card.mkdir(path) })
      case 'sd_rmdir':
        return reply({ ok: card.rmdir(path) })
      case 'sd_open':
        return reply(this.#open(path, String(req.mode ?? 'r')))
      case 'sd_read': {
        const h = this.#handles.get(Number(req.h))
        if (!h || h.mode !== 'r') return reply({ len: -1 })
        const n = Math.max(0, Math.min(Number(req.max ?? 0), h.data.length - h.pos))
        const chunk = h.data.subarray(h.pos, h.pos + n)
        if (req.peek !== true) h.pos += n
        return reply({ len: n, b64: bytesToBase64(chunk) })
      }
      case 'sd_write': {
        const h = this.#handles.get(Number(req.h))
        if (!h || h.mode === 'r') return reply({ len: 0 })
        const add = typeof req.b64 === 'string' ? base64ToBytes(req.b64) : new Uint8Array(0)
        const next = new Uint8Array(h.data.length + add.length)
        next.set(h.data, 0)
        next.set(add, h.data.length)
        h.data = next
        h.dirty = true
        return reply({ len: add.length })
      }
      case 'sd_seek': {
        const h = this.#handles.get(Number(req.h))
        if (!h || h.mode !== 'r') return reply({ ok: false })
        const pos = Number(req.pos ?? 0)
        if (pos < 0 || pos > h.data.length) return reply({ ok: false })
        h.pos = pos
        return reply({ ok: true })
      }
      case 'sd_flush': {
        this.#flush(Number(req.h))
        return reply({})
      }
      case 'sd_close':
        this.#close(Number(req.h))
        return reply({})
      case 'sd_list': {
        const id = this.#next++
        this.#dirIters.set(id, {
          entries: card.list(path).map((e) => `${e.isDirectory ? 'd' : 'f'}:${e.size}:${e.name}`),
          i: 0,
        })
        return reply({ h: card.isDirectory(path) ? id : -1 })
      }
      case 'sd_next': {
        const it = this.#dirIters.get(Number(req.h))
        const entry = it?.entries[it.i++]
        if (!entry) {
          this.#dirIters.delete(Number(req.h))
          return reply({ entry: null })
        }
        return reply({ entry })
      }
      default:
        return reply({ error: `unknown system call "${op}"` })
    }
  }

  #open(path: string, mode: string): GuestMessage {
    const card = this.#card
    if (!card.mounted) return { h: -1 }
    if (card.isDirectory(path)) return { h: -1, dir: true }
    const m = mode === 'w' ? 'w' : mode === 'a' ? 'a' : 'r'
    if (m === 'r') {
      const data = card.read(path)
      if (!data) return { h: -1 }
      const id = this.#next++
      this.#handles.set(id, { path, mode: m, data, pos: 0, dirty: false })
      return { h: id, size: data.length }
    }
    // Opening for write creates the file (or truncates it) at once, like FILE_WRITE.
    const existing = m === 'a' ? card.read(path) : undefined
    if (!card.write(path, existing ?? new Uint8Array(0))) return { h: -1 }
    const id = this.#next++
    this.#handles.set(id, {
      path,
      mode: m,
      data: existing ?? new Uint8Array(0),
      pos: 0,
      dirty: false,
    })
    return { h: id, size: existing?.length ?? 0 }
  }

  #flush(id: number): void {
    const h = this.#handles.get(id)
    if (!h || h.mode === 'r' || !h.dirty) return
    this.#card.write(h.path, h.data)
    h.dirty = false
  }

  #close(id: number): void {
    this.#flush(id)
    this.#handles.delete(id)
  }
}
