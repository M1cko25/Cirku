import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import LeftRail from './LeftRail.vue'

describe('LeftRail', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('labels the assistant button "AI" and gives every label the same fixed-width centred box', () => {
    const wrapper = mount(LeftRail)
    const buttons = wrapper.findAll('button')
    expect(buttons.map((b) => b.text())).toEqual(['Parts', 'Scene', 'World', 'Network', 'AI'])
    expect(wrapper.get('[data-testid="rail-assistant"]').attributes('aria-label')).toBe('Assistant')
    for (const button of buttons) {
      expect(button.classes()).toContain('w-13')
      expect(button.classes()).toContain('overflow-hidden')
      expect(button.get('span').classes()).toContain('text-center')
    }
  })
})
