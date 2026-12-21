import { IMX219, type CameraMode } from '@cirku/parts/camera'
import { encodeJpeg, rgbaAtSize } from '@cirku/sim-core'
import { bytesToBase64 } from './base64'
import type { GuestMessage } from './channel'
import type { GuestCameraBinding, CameraFrameLog } from './guestCamera'
import type { GuestOpResult } from './guestNet'

/**
 * Camera module of a Raspberry Pi guest (9.4, ADR-096): the host side of the `picamera2` stand-in.
 * The Pi's Python asks for `picam_info`, `picam_capture`; the picture comes from the camera part's
 * `CameraFrameSource` (3D scene, webcam, file, or the headless test pattern), resized to the size
 * the script configured, and arrives as raw pixels in the layout libcamera uses for the format.
 */

/** Largest picture the simulator hands a script (a bigger one would not fit the guest channel). */
export const PI_CAMERA_MAX_PIXELS = 4_000_000

type PiFormat = 'RGB888' | 'BGR888' | 'XRGB8888' | 'XBGR8888' | 'YUV420'

/** Channels and byte order in memory, as in libcamera / picamera2 (RGB888 is B,G,R in memory). */
const FORMATS: Readonly<Record<PiFormat, { channels: number; order: readonly number[] }>> = {
  RGB888: { channels: 3, order: [2, 1, 0] },
  BGR888: { channels: 3, order: [0, 1, 2] },
  XRGB8888: { channels: 4, order: [2, 1, 0, -1] },
  XBGR8888: { channels: 4, order: [0, 1, 2, -1] },
  YUV420: { channels: 1, order: [] },
}

const MS = 1_000_000n

export class PiCamera {
  readonly #binding: GuestCameraBinding
  readonly #modes: readonly CameraMode[]
  #index = 0
  #lastNs = -1n
  readonly frames: CameraFrameLog[] = []

  constructor(binding: GuestCameraBinding) {
    this.#binding = binding
    this.#modes = binding.modes ?? IMX219.modes
  }

  get source() {
    return this.#binding.source
  }

  /** The size of the last frame handed out. */
  get size(): { width: number; height: number } {
    const last = this.frames[this.frames.length - 1]
    const m = this.#modes[0]!
    return last ? { width: last.width, height: last.height } : { width: m.width, height: m.height }
  }

  dispose(): void {
    this.#index = 0
    this.#lastNs = -1n
  }

  handle(op: string, req: GuestMessage, guestNs: bigint): GuestOpResult | undefined {
    switch (op) {
      case 'picam_info':
        return {
          kind: 'reply',
          reply: {
            ok: true,
            sensor: this.#binding.sensorId ?? 'imx219',
            modes: this.#modes,
            maxPixels: PI_CAMERA_MAX_PIXELS,
          },
          costNs: 20n * MS,
        }
      case 'picam_capture':
        return this.#capture(req, guestNs)
      default:
        return undefined
    }
  }

  /** The sensor mode a picture of this size is read out of (smallest mode that covers it). */
  #modeFor(width: number, height: number): CameraMode {
    const covers = this.#modes.filter((m) => m.width >= width && m.height >= height)
    if (covers.length === 0) return this.#modes[this.#modes.length - 1]!
    return covers.reduce((a, b) => (a.width * a.height <= b.width * b.height ? a : b))
  }

  #capture(req: GuestMessage, guestNs: bigint): GuestOpResult {
    const width = Math.round(Number(req.width))
    const height = Math.round(Number(req.height))
    const format = String(req.format ?? 'RGB888') as PiFormat
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 16 ||
      height < 16 ||
      width * height > PI_CAMERA_MAX_PIXELS ||
      !(format in FORMATS)
    ) {
      return {
        kind: 'reply',
        reply: { error: `unsupported size or format ${width}x${height} ${format}` },
      }
    }
    const mode = this.#modeFor(width, height)
    const periodNs = BigInt(Math.round(1e9 / mode.fps))
    const at = this.#lastNs < 0n ? guestNs + periodNs : this.#lastNs + periodNs
    const frameNs = at > guestNs ? at : guestNs
    this.#lastNs = frameNs
    const index = this.#index++
    let reply: GuestMessage
    try {
      reply = this.#render(
        width,
        height,
        format,
        frameNs,
        index,
        req.jpeg === true ? Number(req.quality ?? 90) : 0,
      )
    } catch (err) {
      reply = { error: err instanceof Error ? err.message : String(err) }
    }
    return {
      kind: 'block',
      poll: (limitNs) => (frameNs < limitNs ? { atNs: frameNs, reply } : null),
    }
  }

  #render(
    width: number,
    height: number,
    format: PiFormat,
    frameNs: bigint,
    index: number,
    jpegQuality: number,
  ): GuestMessage {
    const image = this.#binding.source.capture({
      cameraId: this.#binding.cameraId,
      width,
      height,
      timeNs: Number(frameNs),
      index,
    })
    if (!image) return { error: 'no frame available' }
    const rgba = rgbaAtSize(image, width, height)
    if (!rgba) return { error: 'the camera source delivered a compressed frame' }
    if (jpegQuality > 0) {
      const bytes = encodeJpeg(rgba, width, height, { quality: jpegQuality })
      this.frames.push({ index, timeNs: Number(frameNs), width, height, bytes: bytes.length })
      return {
        width,
        height,
        format: 'JPEG',
        index,
        timeNs: Number(frameNs),
        b64: bytesToBase64(bytes),
      }
    }
    const f = FORMATS[format]
    let bytes: Uint8Array
    if (format === 'YUV420') {
      bytes = rgbaToI420(rgba, width, height)
    } else {
      bytes = new Uint8Array(width * height * f.channels)
      for (let p = 0, o = 0; p < width * height; p++) {
        for (let c = 0; c < f.channels; c++) {
          const src = f.order[c]!
          bytes[o++] = src < 0 ? 255 : rgba[p * 4 + src]!
        }
      }
    }
    this.frames.push({ index, timeNs: Number(frameNs), width, height, bytes: bytes.length })
    return {
      width,
      height,
      format,
      channels: f.channels,
      index,
      timeNs: Number(frameNs),
      b64: bytesToBase64(bytes),
    }
  }
}

/** Planar YUV 4:2:0 (what picamera2's video configuration delivers): Y, then U, then V. */
function rgbaToI420(rgba: Uint8Array, w: number, h: number): Uint8Array {
  const y = new Uint8Array(w * h)
  const cw = w >> 1
  const ch = h >> 1
  const u = new Uint8Array(cw * ch)
  const v = new Uint8Array(cw * ch)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const p = (j * w + i) * 4
      const r = rgba[p]!
      const g = rgba[p + 1]!
      const b = rgba[p + 2]!
      y[j * w + i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
      if ((i & 1) === 0 && (j & 1) === 0 && i >> 1 < cw && j >> 1 < ch) {
        u[(j >> 1) * cw + (i >> 1)] = Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b)
        v[(j >> 1) * cw + (i >> 1)] = Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)
      }
    }
  }
  const out = new Uint8Array(y.length + u.length + v.length)
  out.set(y, 0)
  out.set(u, y.length)
  out.set(v, y.length + u.length)
  return out
}
