import type { CameraImage } from '@cirku/parts/camera'

/** Nearest-neighbour resize of RGBA pixels (deterministic, no filtering). */
export function resizeRgba(
  src: Uint8Array | Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8Array {
  const out = new Uint8Array(dw * dh * 4)
  if (sw === dw && sh === dh) {
    out.set(src.subarray(0, dw * dh * 4))
    return out
  }
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh))
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw))
      const s = (sy * sw + sx) * 4
      const d = (y * dw + x) * 4
      out[d] = src[s]!
      out[d + 1] = src[s + 1]!
      out[d + 2] = src[s + 2]!
      out[d + 3] = src[s + 3]!
    }
  }
  return out
}

/** The image as RGBA at exactly `w x h` (resized if needed); `null` for a JPEG (not decoded here). */
export function rgbaAtSize(image: CameraImage, w: number, h: number): Uint8Array | null {
  if (image.kind !== 'rgba') return null
  return resizeRgba(image.data, image.width, image.height, w, h)
}
