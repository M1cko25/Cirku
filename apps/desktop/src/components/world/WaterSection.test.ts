import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import type { WaterTank } from '@cirku/project-format'
import WaterSection from './WaterSection.vue'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const tankOf = () => useProjectStore().project.environment.water!.items![0] as WaterTank

describe('WaterSection', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('says what water is for while there is none', () => {
    expect(mount(WaterSection).text()).toContain('No water yet')
  })

  it('changes a tank through commands, one undo step per slider move', async () => {
    const project = useProjectStore()
    project.run('add_water_item', { id: 'tank', kind: 'tank' })
    useEditorStore().selectWaterItem('tank')
    const wrapper = mount(WaterSection)
    expect(wrapper.text()).toContain('2.5 / 3.6 L')

    const slider = wrapper.find<HTMLInputElement>('input[type="range"]')
    slider.element.value = '10'
    await slider.trigger('input')
    slider.element.value = '50'
    await slider.trigger('input')
    expect(wrapper.text()).toContain('1.8 L (50 %)')
    expect(tankOf().litres).toBeCloseTo(2.5)
    await slider.trigger('change')
    expect(tankOf().litres).toBeCloseTo(1.8)
    project.undo()
    expect(tankOf().litres).toBeCloseTo(2.5)
  })

  it('keeps a size within its limits', async () => {
    useProjectStore().run('add_water_item', { id: 'tank', kind: 'tank' })
    useEditorStore().selectWaterItem('tank')
    const width = mount(WaterSection).find('input[aria-label="Width in centimetres"]')
    await width.setValue('0')
    expect(tankOf().widthM).toBeCloseTo(0.03)
    await width.setValue('')
    expect((width.element as HTMLInputElement).value).toBe('3')
  })

  it('draws a hose from the selected tank and sets the rain', async () => {
    const project = useProjectStore()
    const editor = useEditorStore()
    project.run('add_water_item', { id: 'tank', kind: 'tank' })
    editor.selectWaterItem('tank')
    const wrapper = mount(WaterSection)
    const button = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!
    await button('Draw hose').trigger('click')
    expect(editor.drawingHose).toEqual({ from: { kind: 'item', id: 'tank' } })
    await button('Cancel hose').trigger('click')
    expect(editor.drawingHose).toBeNull()
    await button('Heavy').trigger('click')
    expect(project.project.environment.water!.rain).toBe('heavy')
    await nextTick()
    expect(wrapper.text()).toContain('1 hour of rain lasts')
  })
})

describe('picking water', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('drops the other selections, and they drop it', () => {
    const editor = useEditorStore()
    editor.selectPart('led-1')
    editor.selectWaterItem('tank')
    expect(editor.selectedPartIds).toEqual([])
    editor.selectHose('hose')
    expect(editor.selectedWaterItemId).toBeNull()
    editor.selectPart('led-1')
    expect(editor.selectedHoseId).toBeNull()
  })
})
