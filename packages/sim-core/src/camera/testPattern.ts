import type { CameraFrameRequest, CameraFrameSource, CameraImage } from '@cirku/parts/camera'

/** Length of one simulated day for the test pattern's light (seconds of simulated time). */
export const TEST_PATTERN_DAY_S = 120
/** Seconds a person takes to walk across the picture. */
export const TEST_PATTERN_WALK_S = 20

function clamp8(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

/**
 * The deterministic software frame source headless tests use (no WebGL): a flat-shaded "room"
 * seen from the camera. It is a function of the seed and the simulated capture time only, so two
 * runs with the same seed give byte-identical pixels:
 *   - a wall, floor and ceiling band lit by the time of day (a `TEST_PATTERN_DAY_S` s cycle);
 *   - a window whose brightness follows the daylight;
 *   - a person (head and body) who walks left to right every `TEST_PATTERN_WALK_S` s;
 *   - a poster whose colour comes from the seed;
 *   - a 16-cell bar at the bottom showing the frame index in binary, so every frame differs.
 * It stands in for the 3D scene render of the app, which is only available with a GPU.
 */
export class TestPatternSource implements CameraFrameSource {
  readonly deterministic = true
  readonly label = 'Test pattern'
  readonly #seed: number

  constructor(seed = 1) {
    this.#seed = seed >>> 0
  }

  capture(req: CameraFrameRequest): CameraImage {
    const { width: w, height: h } = req
    const t = req.timeNs / 1e9
    const day = 0.5 + 0.5 * Math.cos((t / TEST_PATTERN_DAY_S) * 2 * Math.PI - Math.PI) // night at t = 0, noon at half a day
    const light = 0.25 + 0.75 * day
    const walk = (t / TEST_PATTERN_WALK_S) % 1
    const personX = 0.1 + 0.8 * walk
    const hue = Math.imul(this.#seed + 1, 2654435761) >>> 8
    const poster = [(hue >> 16) & 0xff, (hue >> 8) & 0xff, hue & 0xff]
    const data = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
      const v = y / h
      for (let x = 0; x < w; x++) {
        const u = x / w
        let r: number
        let g: number
        let b: number
        if (v < 0.12) {
          ;[r, g, b] = [200, 200, 205] // ceiling
        } else if (v > 0.72) {
          const k = 90 + 60 * ((u * 8) % 2 < 1 === (v * 8) % 2 < 1 ? 1 : 0.6)
          ;[r, g, b] = [k * 0.8, k * 0.6, k * 0.45] // floor boards
        } else {
          ;[r, g, b] = [180, 175, 160] // wall
        }
        // window (top left): shows the sky
        if (u > 0.08 && u < 0.3 && v > 0.2 && v < 0.5) {
          ;[r, g, b] = [40 + 180 * day, 60 + 170 * day, 110 + 130 * day]
        }
        // poster (right)
        if (u > 0.72 && u < 0.9 && v > 0.22 && v < 0.5)
          [r, g, b] = poster as [number, number, number]
        // person: head circle and body rectangle, feet on the floor line
        const dx = u - personX
        const headDx = dx * (w / h)
        const headDy = v - 0.34
        if (headDx * headDx + headDy * headDy < 0.0016) [r, g, b] = [225, 180, 150]
        else if (Math.abs(dx) < 0.045 && v > 0.38 && v < 0.78) [r, g, b] = [40, 70, 160]
        // frame index bar
        if (v > 0.94) {
          const cell = Math.min(15, Math.floor(u * 16))
          const bit = (req.index >> (15 - cell)) & 1
          ;[r, g, b] = bit ? [255, 255, 255] : [20, 20, 20]
        } else {
          r *= light
          g *= light
          b *= light
        }
        const i = (y * w + x) * 4
        data[i] = clamp8(r)
        data[i + 1] = clamp8(g)
        data[i + 2] = clamp8(b)
        data[i + 3] = 255
      }
    }
    return { kind: 'rgba', width: w, height: h, data }
  }
}
