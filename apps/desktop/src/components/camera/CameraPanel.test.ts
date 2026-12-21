import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { useCameraStore } from '@/stores/camera'
import { useGraphicsStore } from '@/stores/graphics'
import { useProjectStore } from '@/stores/project'
import CameraPanel from './CameraPanel.vue'
import CameraPopout from './CameraPopout.vue'

const T = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } as const

const putImageData = vi.fn()
vi.stubGlobal(
  'ImageData',
  class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  },
)

function pixels(w: number, h: number) {
  return { width: w, height: h, data: new Uint8Array(w * h * 4).fill(90) }
}

function setup(withPi = false) {
  const project = useProjectStore()
  project.run('add_part', { id: 'cam', partId: 'esp32_cam', name: 'Front door', transform: T })
  if (withPi) {
    project.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi 4', transform: T })
    project.run('add_part', { id: 'pc', partId: 'picam_v2', name: 'Garage', transform: T })
    project.run('mount_part', { id: 'pc', hostId: 'pi' })
  }
  return project
}

function mountPanel(platform = createMockPlatform()) {
  return mount(CameraPanel, { global: { provide: { [PlatformKey as symbol]: platform } } })
}

describe('CameraPanel (Phase 9 UI v1, section C)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    putImageData.mockClear()
    HTMLCanvasElement.prototype.getContext = (() => ({ putImageData })) as never
  })

  it('says what to place when the project has no camera', () => {
    const w = mountPanel()
    expect(w.get('[data-testid="camera-empty"]').text()).toContain('Place an ESP32-CAM')
  })

  it('shows the picture with resolution, fps and source under it', async () => {
    setup()
    const store = useCameraStore()
    const w = mountPanel()
    expect(w.get('[data-testid="camera-name"]').text()).toBe('Front door')
    expect(w.find('[data-testid="camera-waiting"]').exists()).toBe(true)
    store.setFrame('cam', pixels(320, 240), 0)
    store.setFrame('cam', pixels(320, 240), 100)
    store.setFrame('cam', pixels(320, 240), 200)
    await w.vm.$nextTick()
    const info = w.get('[data-testid="camera-info"]').text()
    expect(info).toContain('320 x 240')
    expect(info).toMatch(/\d+ fps/)
    expect(info).toContain('3D scene')
    expect(putImageData).toHaveBeenCalled()
  })

  it('has a picker with a Pi camera next to the ESP32-CAM, and switches the picture', async () => {
    setup(true)
    const store = useCameraStore()
    const w = mountPanel()
    const picker = w.get('[data-testid="camera-picker"]')
    expect(picker.findAll('option').map((o) => o.text())).toEqual([
      'Front door',
      'Garage (on Pi 4)',
    ])
    await picker.setValue('pc')
    expect(store.activeId).toBe('pc')
    store.setFrame('pc', pixels(64, 48), 0)
    await w.vm.$nextTick()
    expect(w.get('[data-testid="camera-info"]').text()).toContain('64 x 48')
  })

  it('names the source of a webcam camera as live, not repeatable', async () => {
    const project = setup()
    project.run('set_part_property', { id: 'cam', key: 'picture_source', value: 'webcam' })
    const w = mountPanel()
    useCameraStore().setFrame('cam', pixels(8, 8), 0)
    await w.vm.$nextTick()
    expect(w.get('[data-testid="camera-info"]').text()).toContain('Webcam (live, not repeatable)')
  })

  it('shows "Low graphics: 5 fps" only on Low graphics', async () => {
    setup()
    const w = mountPanel()
    expect(w.find('[data-testid="camera-low-note"]').exists()).toBe(false)
    useGraphicsStore().setSetting('low')
    await w.vm.$nextTick()
    expect(w.get('[data-testid="camera-low-note"]').text()).toBe('Low graphics: 5 fps')
  })

  it('shows the permission fallback message', async () => {
    setup()
    const store = useCameraStore()
    const w = mountPanel()
    store.fallback = {
      cam: 'Webcam permission was refused (or no webcam was found). Showing the 3D scene instead.',
    }
    await w.vm.$nextTick()
    expect(w.get('[data-testid="camera-fallback"]').text()).toContain(
      'Showing the 3D scene instead',
    )
  })

  it('Snapshot saves the picture as a PNG; it is disabled before a picture exists', async () => {
    setup()
    const platform = createMockPlatform()
    const save = vi.spyOn(platform, 'saveFileDialog').mockResolvedValue('C:\\p\\door.png')
    const write = vi.spyOn(platform, 'writeBinaryFile').mockResolvedValue()
    const w = mountPanel(platform)
    expect(w.get('[data-testid="camera-snapshot"]').attributes('disabled')).toBeDefined()
    useCameraStore().setFrame('cam', pixels(4, 2), 0)
    await w.vm.$nextTick()
    await w.get('[data-testid="camera-snapshot"]').trigger('click')
    await vi.waitFor(() => expect(write).toHaveBeenCalled())
    expect(save.mock.calls[0]![0]!.defaultPath).toMatch(/front-door-\d{8}-\d{6}\.png$/)
    const [path, bytes] = write.mock.calls[0]!
    expect(path).toBe('C:\\p\\door.png')
    expect([...(bytes as Uint8Array).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]) // PNG
  })

  it('Pop out opens the floating window, which can be closed', async () => {
    setup()
    const store = useCameraStore()
    const w = mountPanel()
    await w.get('[data-testid="camera-popout"]').trigger('click')
    expect(store.popout).toBe(true)
    expect(w.find('[data-testid="camera-popped-out"]').exists()).toBe(true)
    const pop = mount(CameraPopout)
    store.setFrame('cam', pixels(8, 6), 0)
    await pop.vm.$nextTick()
    expect(pop.get('[data-testid="camera-popout-window"]').text()).toContain('Front door')
    await pop.get('[data-testid="camera-popout-close"]').trigger('click')
    expect(store.popout).toBe(false)
  })

  it('asks the viewport for a preview only while the panel is open', () => {
    setup()
    const store = useCameraStore()
    expect(store.previewId).toBeNull()
    const w = mountPanel()
    expect(store.previewId).toBe('cam')
    w.unmount()
    expect(store.previewId).toBeNull()
  })
})
