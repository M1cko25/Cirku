import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CirkuLoader from './CirkuLoader.vue'

describe('CirkuLoader', () => {
  it('renders the logo shape at the asked size with an accessible name', () => {
    const w = mount(CirkuLoader, { props: { size: 16, label: 'Compiling' } })
    const svg = w.find('svg')
    expect(svg.attributes('width')).toBe('16')
    expect(svg.attributes('aria-label')).toBe('Compiling')
    expect(w.findAll('circle').length).toBe(4) // ring, pulse, hub, pad
    expect(w.find('path.cl-spoke').exists()).toBe(true)
  })
})
