import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { FireItem } from '@cirku/project-format'
import FireSection from './FireSection.vue'
import { fireReading, lightProblem } from '@/services/fireView'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const itemOf = (id: string): FireItem =>
  useProjectStore().project.environment.fire!.items!.find((i) => i.id === id)!

function open(kind: FireItem['kind']) {
  useProjectStore().run('add_fire_item', { id: kind, kind })
  useEditorStore().selectFireItem(kind)
  return mount(FireSection)
}
const button = (w: ReturnType<typeof mount>, label: string) =>
  w.findAll('button').find((b) => b.text() === label)!

describe('FireSection', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('says what fire is for while there is none', () => {
    expect(mount(FireSection).text()).toContain('No fire yet')
  })

  it('changes a fire through commands, one undo step per slider move', async () => {
    const wrapper = open('fire')
    const size = wrapper.find<HTMLInputElement>('input[type="range"]')
    size.element.value = '30'
    await size.trigger('input')
    expect(wrapper.text()).toContain('30 cm')
    expect(itemOf('fire').sizeM).toBe(0.2)
    await size.trigger('change')
    expect(itemOf('fire').sizeM).toBe(0.3)
    useProjectStore().undo()
    expect(itemOf('fire').sizeM).toBe(0.2)

    await button(wrapper, 'After 10 s').trigger('click')
    expect(itemOf('fire').start).toBe('delay')
    await wrapper.find('[aria-label="Grows"]').trigger('click')
    expect(itemOf('fire').growSec).toBe(30)
  })

  it('sets what a box is made of, and hides that when it cannot burn', async () => {
    const wrapper = open('box')
    await button(wrapper, 'Paper').trigger('click')
    expect(itemOf('box').burn).toEqual({ material: 'paper', burnSec: 60 })
    await wrapper.find('input[aria-label="Burns for, in seconds"]').setValue('1')
    expect(itemOf('box').burn!.burnSec).toBe(5)
    await wrapper.find('input[aria-label="Height in centimetres"]').setValue('80')
    expect(itemOf('box').boxM).toEqual([0.3, 0.8, 0.3])
    await wrapper.find('[aria-label="Can burn"]').trigger('click')
    expect(itemOf('box').canBurn).toBe(false)
    expect(wrapper.text()).not.toContain('Material')
  })

  it('sets the room and how fast smoke clears', async () => {
    const wrapper = open('smoke')
    await button(wrapper, 'Fast').trigger('click')
    await wrapper.find('input[aria-label="Room height in metres"]').setValue('99')
    expect(useProjectStore().project.environment.fire).toMatchObject({
      clearing: 'fast',
      roomM: [4, 4, 10],
    })
  })
})

describe('what a row says while running', () => {
  const cold = { burning: false, level: 0, smoke: 0.2, heat: 0, burnt: false }
  it('names every state', () => {
    expect(fireReading(undefined)).toBe('')
    expect(fireReading(cold)).toBe('off')
    expect(fireReading({ ...cold, heat: 0.62 })).toBe('62 % heated')
    expect(fireReading({ ...cold, burning: true })).toBe('burning')
    expect(fireReading({ ...cold, burning: true }, 'smoke')).toBe('smoking')
    expect(fireReading({ ...cold, burnt: true })).toBe('burnt')
  })
  it('explains why something cannot be lit', () => {
    const items = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`f${i}`, { ...cold, burning: true }]),
    )
    const state = { items: { ...items, box: cold }, ceilingPpm: 0, tablePpm: 0, roomRiseC: 0 }
    expect(lightProblem(state, 'box')).toContain('At most 8')
    expect(lightProblem({ ...state, items: { box: cold } }, 'box')).toBeNull()
  })
})

describe('picking a fire', () => {
  beforeEach(() => setActivePinia(createPinia()))
  it('drops the other selections, and they drop it', () => {
    const editor = useEditorStore()
    editor.selectWaterItem('tank')
    editor.selectFireItem('fire')
    expect(editor.selectedWaterItemId).toBeNull()
    editor.selectWaterItem('tank')
    expect(editor.selectedFireItemId).toBeNull()
    editor.selectFireItem('fire')
    editor.selectPart('led-1')
    expect(editor.selectedFireItemId).toBeNull()
  })
})
