// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { encodePng } from './pngEncode'

describe('encodePng', () => {
  it('writes a PNG that decodes to the same pixels', async () => {
    const w = 5
    const h = 3
    const rgba = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = i * 16
      rgba[i * 4 + 1] = 255 - i * 8
      rgba[i * 4 + 2] = 7
      rgba[i * 4 + 3] = 255
    }
    const png = encodePng(rgba, w, h)
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const { data, info } = await sharp(Buffer.from(png)).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: w, height: h, channels: 4 })
    expect([...data]).toEqual([...rgba])
  })

  it('rejects too little pixel data', () => {
    expect(() => encodePng(new Uint8Array(4), 2, 2)).toThrow(RangeError)
  })
})
