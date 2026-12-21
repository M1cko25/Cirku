import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { cameraRenderPlan, OV2640 } from '@cirku/parts/camera'
import {
  CameraFrameMailbox,
  encodeJpeg,
  jpegQualityFromEsp,
  TestPatternSource,
  VirtualSdCard,
} from './index'

const req = (over: Partial<Parameters<TestPatternSource['capture']>[0]> = {}) => ({
  cameraId: 'cam-1',
  width: 160,
  height: 120,
  timeNs: 0,
  index: 0,
  ...over,
})

function rgbaOf(src: TestPatternSource, r = req()) {
  const img = src.capture(r)
  if (img.kind !== 'rgba') throw new Error('expected rgba')
  return img
}

describe('JPEG encoder', () => {
  it('writes SOI/EOI and decodes to the same size and close colours', async () => {
    const img = rgbaOf(new TestPatternSource(7))
    const jpeg = encodeJpeg(img.data, img.width, img.height, { quality: 90 })
    expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8])
    expect([jpeg[jpeg.length - 2], jpeg[jpeg.length - 1]]).toEqual([0xff, 0xd9])
    const decoded = await sharp(Buffer.from(jpeg))
      .raw()
      .ensureAlpha()
      .toBuffer({ resolveWithObject: true })
    expect(decoded.info.width).toBe(160)
    expect(decoded.info.height).toBe(120)
    let err = 0
    for (let i = 0; i < img.data.length; i += 4) {
      err +=
        Math.abs(decoded.data[i]! - img.data[i]!) +
        Math.abs(decoded.data[i + 1]! - img.data[i + 1]!)
    }
    expect(err / (img.width * img.height * 2)).toBeLessThan(6)
  })

  it('handles sizes that are not multiples of 8 and the flips', async () => {
    const data = new Uint8Array(13 * 9 * 4)
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 13; x++) data.set([x * 19, y * 28, 80, 255], (y * 13 + x) * 4)
    const plain = encodeJpeg(data, 13, 9, { quality: 95 })
    const flipped = encodeJpeg(data, 13, 9, { quality: 95, flipV: true })
    const a = await sharp(Buffer.from(plain)).raw().toBuffer({ resolveWithObject: true })
    const b = await sharp(Buffer.from(flipped)).raw().toBuffer({ resolveWithObject: true })
    expect(a.info).toMatchObject({ width: 13, height: 9 })
    // the top-left pixel of the flipped picture is near the bottom-left of the plain one
    expect(Math.abs(b.data[1]! - a.data[8 * 13 * 3 + 1]!)).toBeLessThan(12)
  })

  it('is deterministic and lower quality is smaller', () => {
    const img = rgbaOf(new TestPatternSource(3), req({ width: 320, height: 240 }))
    const a = encodeJpeg(img.data, 320, 240, { quality: 80 })
    const b = encodeJpeg(img.data, 320, 240, { quality: 80 })
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
    expect(encodeJpeg(img.data, 320, 240, { quality: 20 }).length).toBeLessThan(a.length)
  })

  it('maps esp32-camera quality (0 best) to a descending scale', () => {
    expect(jpegQualityFromEsp(0)).toBe(100)
    expect(jpegQualityFromEsp(63)).toBe(5)
    expect(jpegQualityFromEsp(10)).toBeGreaterThan(jpegQualityFromEsp(30))
  })
})

describe('test pattern source', () => {
  const sha = (img: { data: Uint8Array | Uint8ClampedArray }) =>
    createHash('sha256').update(img.data).digest('hex')

  it('same seed and time give the same pixels; seed, time and index change them', () => {
    const a = rgbaOf(new TestPatternSource(1))
    expect(sha(rgbaOf(new TestPatternSource(1)))).toBe(sha(a))
    expect(sha(rgbaOf(new TestPatternSource(2)))).not.toBe(sha(a))
    expect(sha(rgbaOf(new TestPatternSource(1), req({ timeNs: 5e9 })))).not.toBe(sha(a))
    expect(sha(rgbaOf(new TestPatternSource(1), req({ index: 1 })))).not.toBe(sha(a))
  })

  it('shows the day/night cycle: noon is brighter than midnight', () => {
    const mean = (img: { data: Uint8Array | Uint8ClampedArray }) => {
      let s = 0
      for (let i = 0; i < img.data.length; i += 4)
        s += img.data[i]! + img.data[i + 1]! + img.data[i + 2]!
      return s / img.data.length
    }
    const src = new TestPatternSource(1)
    expect(mean(rgbaOf(src, req({ timeNs: 60e9 })))).toBeGreaterThan(
      mean(rgbaOf(src, req({ timeNs: 0 }))) * 1.5,
    )
  })
})

describe('frame mailbox', () => {
  it('returns null before the first frame, then the newest, resampled to the asked size', () => {
    const box = new CameraFrameMailbox('3D scene')
    expect(box.capture(req())).toBeNull()
    box.push('cam-1', { kind: 'rgba', width: 2, height: 2, data: new Uint8Array(16).fill(9) })
    const out = box.capture(req({ width: 4, height: 4 }))
    expect(out).toMatchObject({ kind: 'rgba', width: 4, height: 4 })
    expect(box.framesReceived('cam-1')).toBe(1)
    expect(box.deterministic).toBe(false)
  })
})

describe('render plan', () => {
  const uxga = { width: 1600, height: 1200, fps: 8 }
  it('Low renders smaller and less often', () => {
    expect(cameraRenderPlan('low', uxga)).toEqual({ width: 320, height: 240, fps: 5 })
    expect(cameraRenderPlan('high', uxga)).toEqual(uxga)
    const qvga = OV2640.modes.find((m) => m.id === 'QVGA')!
    expect(cameraRenderPlan('low', qvga)).toEqual({ width: 320, height: 240, fps: 5 })
  })
})

describe('virtual SD card', () => {
  it('writes, appends, lists, reads back and removes; refuses when not mounted', () => {
    const sd = new VirtualSdCard()
    expect(sd.write('/a.txt', new Uint8Array([1]))).toBe(false)
    expect(sd.begin()).toBe(true)
    expect(sd.mkdir('/photos')).toBe(true)
    expect(sd.write('/photos/p1.jpg', new Uint8Array([1, 2, 3]))).toBe(true)
    expect(sd.write('/photos/p1.jpg', new Uint8Array([4]), true)).toBe(true)
    expect(Array.from(sd.read('/photos/p1.jpg')!)).toEqual([1, 2, 3, 4])
    expect(sd.exists('photos/p1.jpg')).toBe(true)
    expect(sd.list('/photos')).toEqual([{ name: 'p1.jpg', isDirectory: false, size: 4 }])
    expect(sd.list('/').map((e) => e.name)).toEqual(['photos'])
    expect(sd.write('/nofolder/x', new Uint8Array(1))).toBe(false)
    expect(sd.usedBytes).toBe(4)
    expect(sd.remove('/photos/p1.jpg')).toBe(true)
    expect(sd.exists('/photos/p1.jpg')).toBe(false)
    expect(sd.write('/../etc', new Uint8Array(1))).toBe(false)
    sd.reset()
    expect(sd.mounted).toBe(false)
  })
})
