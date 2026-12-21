import { WEBCAM_FALLBACK_MESSAGE } from '@cirku/parts/camera'
import { describe, expect, it, vi } from 'vitest'
import { CameraFeed, fitFeedSize } from './cameraFeed'

describe('fitFeedSize', () => {
  it('scales down to 640 wide, keeps the aspect, never up-scales', () => {
    expect(fitFeedSize(1920, 1080)).toEqual({ width: 640, height: 360 })
    expect(fitFeedSize(320, 240)).toEqual({ width: 320, height: 240 })
    expect(fitFeedSize(0, 0)).toEqual({ width: 2, height: 2 })
  })
})

describe('CameraFeed webcam', () => {
  it('reports the fallback message when permission is refused', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    const feed = new CameraFeed(() => {}, { mediaDevices: { getUserMedia } })
    const result = await feed.startWebcam()
    expect(result).toEqual({ ok: false, message: WEBCAM_FALLBACK_MESSAGE })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(feed.running).toBe(false)
  })

  it('reports the fallback message when there is no webcam API at all', async () => {
    const feed = new CameraFeed(() => {}, { mediaDevices: {} as MediaDevices })
    expect(await feed.startWebcam()).toMatchObject({ ok: false, message: WEBCAM_FALLBACK_MESSAGE })
  })

  it('does not touch the webcam until asked', () => {
    const getUserMedia = vi.fn()
    new CameraFeed(() => {}, { mediaDevices: { getUserMedia } })
    expect(getUserMedia).not.toHaveBeenCalled()
  })
})

describe('CameraFeed files', () => {
  it('rejects a file that is neither an image nor a video', async () => {
    const feed = new CameraFeed(() => {})
    const r = await feed.startFile(new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(r).toMatchObject({ ok: false })
    expect((r as { message: string }).message).toContain('notes.txt')
  })

  it('delivers RGBA frames from an image', async () => {
    const frames: { width: number; height: number; data: Uint8Array }[] = []
    const ctx = {
      drawImage: vi.fn(),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4).fill(200),
      }),
    }
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    const feed = new CameraFeed((f) => frames.push(f), {
      createImageBitmap: async () => ({ width: 800, height: 400, close() {} }) as ImageBitmap,
      createCanvas: () => canvas,
      setInterval: () => 1,
      clearInterval: () => {},
    })
    const r = await feed.startFile(new File(['x'], 'room.png', { type: 'image/png' }))
    expect(r).toEqual({ ok: true })
    expect(frames).toHaveLength(1)
    expect(frames[0]).toMatchObject({ width: 640, height: 320 })
    expect(frames[0]!.data[0]).toBe(200)
    feed.stop()
    expect(feed.running).toBe(false)
  })
})
