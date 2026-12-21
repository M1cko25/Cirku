import { WEBCAM_FALLBACK_MESSAGE } from '@cirku/parts/camera'

/**
 * Pictures from the user's webcam, an image file or a video file (9.2). The feed decodes into a
 * small RGBA frame (at most `maxWidth` wide) on a timer and hands it on; the simulation reads the
 * newest one. These sources are live: they are not repeatable run to run (9.6).
 *
 * The webcam is only opened when the user picks it (the OS asks for permission then); a refusal or
 * a missing device is reported as `{ ok: false }` with the message the Camera panel shows.
 */

export interface FeedFrame {
  width: number
  height: number
  /** RGBA, top row first. */
  data: Uint8Array
}

export type FeedResult = { ok: true } | { ok: false; message: string }

export interface CameraFeedDeps {
  readonly mediaDevices?: Pick<MediaDevices, 'getUserMedia'>
  readonly createVideo?: () => HTMLVideoElement
  readonly createCanvas?: () => HTMLCanvasElement
  readonly createImageBitmap?: (blob: Blob) => Promise<ImageBitmap>
  readonly setInterval?: (fn: () => void, ms: number) => number
  readonly clearInterval?: (id: number) => void
}

/** Largest picture the feed delivers (wide side). */
export const FEED_MAX_WIDTH = 640

/** Size that fits `maxWidth` wide, keeping the aspect ratio (never up-scales). */
export function fitFeedSize(
  width: number,
  height: number,
  maxWidth = FEED_MAX_WIDTH,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 2, height: 2 }
  const scale = Math.min(1, maxWidth / width)
  return {
    width: Math.max(2, Math.round(width * scale)),
    height: Math.max(2, Math.round(height * scale)),
  }
}

export class CameraFeed {
  readonly #deps: CameraFeedDeps
  readonly #onFrame: (frame: FeedFrame) => void
  #stream: MediaStream | null = null
  #video: HTMLVideoElement | null = null
  #objectUrl: string | null = null
  #bitmap: ImageBitmap | null = null
  #canvas: HTMLCanvasElement | null = null
  #timer: number | null = null
  #fps = 15
  #running = false

  constructor(onFrame: (frame: FeedFrame) => void, deps: CameraFeedDeps = {}) {
    this.#onFrame = onFrame
    this.#deps = deps
  }

  get running(): boolean {
    return this.#running
  }

  /** Delivery rate (Low graphics uses 5). */
  setFps(fps: number): void {
    this.#fps = Math.max(1, Math.min(30, Math.round(fps)))
    if (this.#running) this.#schedule()
  }

  /** Asks the OS for the webcam (permission prompt) and starts delivering frames. */
  async startWebcam(): Promise<FeedResult> {
    this.stop()
    const devices = this.#deps.mediaDevices ?? globalThis.navigator?.mediaDevices
    if (!devices?.getUserMedia) return { ok: false, message: WEBCAM_FALLBACK_MESSAGE }
    try {
      this.#stream = await devices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      })
    } catch {
      return { ok: false, message: WEBCAM_FALLBACK_MESSAGE }
    }
    const video = this.#makeVideo()
    video.srcObject = this.#stream
    try {
      await video.play()
    } catch {
      this.stop()
      return { ok: false, message: WEBCAM_FALLBACK_MESSAGE }
    }
    this.#video = video
    this.#start()
    return { ok: true }
  }

  /** Starts from an image or a video file (a video loops). */
  async startFile(file: File): Promise<FeedResult> {
    this.stop()
    if (file.type.startsWith('image/')) {
      try {
        const make = this.#deps.createImageBitmap ?? globalThis.createImageBitmap
        this.#bitmap = await make(file)
      } catch {
        return { ok: false, message: `${file.name} could not be read as a picture.` }
      }
      this.#start()
      return { ok: true }
    }
    if (!file.type.startsWith('video/')) {
      return { ok: false, message: `${file.name} is not an image or a video file.` }
    }
    const video = this.#makeVideo()
    this.#objectUrl = URL.createObjectURL(file)
    video.src = this.#objectUrl
    video.loop = true
    try {
      await video.play()
    } catch {
      this.stop()
      return { ok: false, message: `${file.name} could not be played.` }
    }
    this.#video = video
    this.#start()
    return { ok: true }
  }

  stop(): void {
    if (this.#timer !== null) (this.#deps.clearInterval ?? clearInterval)(this.#timer)
    this.#timer = null
    this.#running = false
    this.#stream?.getTracks().forEach((t) => t.stop())
    this.#stream = null
    if (this.#video) {
      this.#video.pause()
      this.#video.srcObject = null
      this.#video.removeAttribute('src')
      this.#video = null
    }
    if (this.#objectUrl) URL.revokeObjectURL(this.#objectUrl)
    this.#objectUrl = null
    this.#bitmap?.close?.()
    this.#bitmap = null
  }

  #makeVideo(): HTMLVideoElement {
    const video = this.#deps.createVideo?.() ?? document.createElement('video')
    video.muted = true
    video.playsInline = true
    return video
  }

  #start(): void {
    this.#running = true
    this.#schedule()
    this.grab()
  }

  #schedule(): void {
    if (this.#timer !== null) (this.#deps.clearInterval ?? clearInterval)(this.#timer)
    // A still picture changes never: a slow tick is enough to keep the newest frame fresh.
    const fps = this.#bitmap ? 2 : this.#fps
    this.#timer = (this.#deps.setInterval ?? setInterval)(() => this.grab(), 1000 / fps) as number
  }

  /** Decodes the current picture into an RGBA frame and delivers it. */
  grab(): void {
    const source: CanvasImageSource | null = this.#bitmap ?? this.#video
    if (!source) return
    const sw = this.#bitmap ? this.#bitmap.width : (this.#video?.videoWidth ?? 0)
    const sh = this.#bitmap ? this.#bitmap.height : (this.#video?.videoHeight ?? 0)
    if (sw === 0 || sh === 0) return // the video has not got its first frame yet
    const { width, height } = fitFeedSize(sw, sh)
    const canvas = (this.#canvas ??=
      this.#deps.createCanvas?.() ?? document.createElement('canvas'))
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.drawImage(source, 0, 0, width, height)
    const pixels = ctx.getImageData(0, 0, width, height)
    this.#onFrame({ width, height, data: new Uint8Array(pixels.data.buffer.slice(0)) })
  }
}
