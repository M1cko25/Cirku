import { describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { PlatformKey, createMockPlatform, usePlatform } from './index'

describe('platform layer', () => {
  it('gives components the installed platform', async () => {
    let seen = ''
    const Probe = defineComponent({
      setup() {
        const platform = usePlatform()
        void platform.appVersion().then((v) => (seen = v))
        return () => h('span', platform.kind)
      },
    })
    const wrapper = mount(Probe, {
      global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
    })
    await Promise.resolve()
    expect(wrapper.text()).toBe('mock')
    expect(seen).toBe('0.0.0-mock')
  })
})
