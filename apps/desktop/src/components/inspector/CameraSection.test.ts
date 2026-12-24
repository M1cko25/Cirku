import { beforeEach, describe, expect, it } from 'vitest'
import { config, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { createPinia, setActivePinia } from 'pinia'
import { useCameraStore } from '@/stores/camera'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import CameraSection from './CameraSection.vue'
import PartInspector from './PartInspector.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

const T = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } as const

function setup(source?: string) {
  const store = useProjectStore()
  store.run('add_part', { id: 'cam', partId: 'esp32_cam', name: 'Cam', transform: T })
  if (source) store.run('set_part_property', { id: 'cam', key: 'picture_source', value: source })
  return store.project.parts.find((p) => p.id === 'cam')!
}

describe('CameraSection (Phase 9 UI v1, section C)', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('the 3D scene is the default and needs no extra control', () => {
    const w = mount(CameraSection, { props: { part: setup() } })
    expect(w.get('[data-testid="camera-section-source"]').text()).toContain('3D scene')
    expect(w.find('[data-testid="camera-section-choose-file"]').exists()).toBe(false)
    expect(w.find('[data-testid="camera-section-live-note"]').exists()).toBe(false)
  })

  it('a file source offers the file picker and says the run is not repeatable', () => {
    const w = mount(CameraSection, { props: { part: setup('file') } })
    expect(w.get('[data-testid="camera-section-choose-file"]').text()).toContain('Choose an image')
    expect(w.get('[data-testid="camera-section-live-note"]').text()).toContain('not repeatable')
  })

  it('shows the webcam fallback message and opens the Camera tab', async () => {
    const part = setup()
    const cameras = useCameraStore()
    cameras.fallback = { cam: 'Webcam permission was refused.' }
    const w = mount(CameraSection, { props: { part } })
    expect(w.get('[data-testid="camera-section-fallback"]').text()).toContain('refused')
    await w.get('[data-testid="camera-section-open-panel"]').trigger('click')
    expect(useEditorStore().activeBottomTab).toBe('camera')
    expect(cameras.activeId).toBe('cam')
  })

  it('appears in the part inspector for a camera part only', () => {
    const part = setup()
    const w = mount(PartInspector, { props: { part } })
    expect(w.find('[data-testid="camera-section"]').exists()).toBe(true)
    const store = useProjectStore()
    store.run('add_part', { id: 'u', partId: 'uno', name: 'U', transform: T })
    const u = mount(PartInspector, {
      props: { part: store.project.parts.find((p) => p.id === 'u')! },
    })
    expect(u.find('[data-testid="camera-section"]').exists()).toBe(false)
  })
})
