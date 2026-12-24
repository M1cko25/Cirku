import { describe, expect, it } from 'vitest'
import { config, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { getCatalogPart } from '@/services/partsCatalog'
import PlacingInspector from './PlacingInspector.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

describe('PlacingInspector', () => {
  it('shows Placing header, pin names/types, and Shortcuts without auto-wire UI', () => {
    const dht22 = getCatalogPart('dht22')
    expect(dht22).toBeDefined()

    const wrapper = mount(PlacingInspector, {
      props: { part: dht22! },
    })

    expect(wrapper.text()).toContain(`Placing ${dht22!.displayName}`)
    expect(wrapper.text()).toContain('VCC')
    expect(wrapper.text()).toContain('DATA')
    expect(wrapper.text()).toContain('GND')
    expect(wrapper.text()).toContain('Rotate 90°')
    expect(wrapper.text()).toContain('Place freely')
    expect(wrapper.text()).toContain('Cancel')
    expect(wrapper.text().toLowerCase()).not.toContain('auto-wire')
    expect(wrapper.text().toLowerCase()).not.toContain('suggested')
  })
})
