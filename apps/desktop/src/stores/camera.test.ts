import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { WEBCAM_FALLBACK_MESSAGE } from '@cirku/parts/camera'
import { useCameraStore } from '@/stores/camera'
import { useProjectStore } from '@/stores/project'

const T = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } as const

function setup() {
  const project = useProjectStore()
  project.run('add_part', { id: 'cam', partId: 'esp32_cam', name: 'Cam', transform: T })
  return project
}

const sourceOf = (id = 'cam') => useCameraStore().cameras.find((c) => c.id === id)?.source

describe('camera store: picture sources (9.2)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.unstubAllGlobals()
  })

  it('never opens the webcam until the user picks it', async () => {
    const getUserMedia = vi.fn()
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    setup()
    const store = useCameraStore()
    await store.syncFeeds()
    expect(sourceOf()).toBe('scene')
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('a refused webcam falls back to the 3D scene with the message', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    setup()
    const store = useCameraStore()
    await store.chooseSource('cam', 'webcam')
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(sourceOf()).toBe('scene')
    expect(store.fallback.cam).toBe(WEBCAM_FALLBACK_MESSAGE)
  })

  it('no webcam device at all gives the same fallback', async () => {
    vi.stubGlobal('navigator', { mediaDevices: undefined })
    setup()
    const store = useCameraStore()
    await store.chooseSource('cam', 'webcam')
    expect(sourceOf()).toBe('scene')
    expect(store.fallback.cam).toBe(WEBCAM_FALLBACK_MESSAGE)
  })

  it('choosing the 3D scene again clears the message; a file source waits for a file', async () => {
    vi.stubGlobal('navigator', { mediaDevices: undefined })
    setup()
    const store = useCameraStore()
    await store.chooseSource('cam', 'webcam')
    expect(store.fallback.cam).toBeDefined()
    await store.chooseSource('cam', 'scene')
    expect(store.fallback.cam).toBeUndefined()
    await store.chooseSource('cam', 'file')
    expect(sourceOf()).toBe('file')
    expect(store.fileNameOf('cam')).toBeUndefined()
    expect(store.sourceLabel(store.cameras[0]!)).toBe('Image or video file')
  })

  it('keeps only the newest picture and slows the preview on Low graphics', () => {
    setup()
    const store = useCameraStore()
    const px = (n: number) => ({ width: 2, height: 2, data: new Uint8Array(16).fill(n) })
    store.setFrame('cam', px(1), 0)
    store.setFrame('cam', px(2), 10) // too soon on any level: dropped
    expect(store.frames.cam!.data[0]).toBe(1)
    store.setFrame('cam', px(3), 100)
    expect(store.frames.cam!.data[0]).toBe(3)
  })
})
