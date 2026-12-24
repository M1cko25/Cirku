import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { MANUAL_PAGES, manualUrl } from '@/services/manual'
import ManualLink from './ManualLink.vue'

describe('ManualLink', () => {
  it('opens the page in the user’s browser', async () => {
    const openExternalUrl = vi.fn(async () => {})
    const wrapper = mount(ManualLink, {
      props: { path: MANUAL_PAGES.noWifi, about: 'Wi-Fi connections' },
      global: { provide: { [PlatformKey as symbol]: createMockPlatform({ openExternalUrl }) } },
    })
    expect(wrapper.attributes('aria-label')).toBe('Learn more about Wi-Fi connections')
    await wrapper.trigger('click')
    expect(openExternalUrl).toHaveBeenCalledWith(manualUrl(MANUAL_PAGES.noWifi))
  })
})
