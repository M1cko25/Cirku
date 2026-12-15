import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import PartInspector from './PartInspector.vue'

describe('PartInspector', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('displays position in cm and commits move_part in metres with undo support', async () => {
    const store = useProjectStore()
    store.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.092, 0.0125, 0.005], rotation: [0, 0, 0, 1], scale: 1 },
    })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    const xInput = wrapper.get<HTMLInputElement>('input[aria-label="Position X (cm)"]')
    expect(xInput.element.value).toBe('9.20')

    await xInput.setValue('12.5')
    await xInput.trigger('blur')

    expect(store.project.parts[0]?.transform.position[0]).toBeCloseTo(0.125, 6)

    store.undo()
    expect(store.project.parts[0]?.transform.position[0]).toBeCloseTo(0.092, 6)
  })

  it('updates displayed coordinates live during drag and clamps Y >= 0', async () => {
    const projectStore = useProjectStore()
    const editorStore = useEditorStore()
    projectStore.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.01, 0.02, 0.03], rotation: [0, 0, 0, 1], scale: 1 },
    })

    const wrapper = mount(PartInspector, {
      props: { part: projectStore.project.parts[0]! },
    })

    editorStore.setLiveTransform('led-1', {
      position: [0.055, 0.0085, -0.02],
      rotation: [0, 0, 0, 1],
      scale: 1,
    })
    await nextTick()

    expect(wrapper.get<HTMLInputElement>('input[aria-label="Position X (cm)"]').element.value).toBe(
      '5.50',
    )
    expect(wrapper.get<HTMLInputElement>('input[aria-label="Position Y (cm)"]').element.value).toBe(
      '0.85',
    )

    editorStore.clearLiveTransform()
    await nextTick()

    const yInput = wrapper.get<HTMLInputElement>('input[aria-label="Position Y (cm)"]')
    await yInput.setValue('-4.5')
    await yInput.trigger('blur')
    expect(projectStore.project.parts[0]?.transform.position[1]).toBe(0)
  })

  it('renames the part through rename_part command', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    const nameInput = wrapper.get<HTMLInputElement>('input[aria-label="Part name"]')
    await nameInput.setValue('Main Controller')
    await nameInput.trigger('blur')

    expect(store.project.parts[0]?.name).toBe('Main Controller')
  })
})
