import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { createPinia, setActivePinia } from 'pinia'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import NetworkInspectorSection from './NetworkInspectorSection.vue'
import PartInspector from './PartInspector.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

describe('NetworkInspectorSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function seed() {
    const project = useProjectStore()
    project.run('add_part', { id: 'router-1', partId: 'wifi_router', name: 'Router 1' })
    project.run('add_part', { id: 'esp-1', partId: 'esp32_devkit_v1', name: 'ESP32 1' })
    return project.project.parts.find((p) => p.id === 'esp-1')!
  }

  it('shows offline values and a disabled Disconnect switch when not running', () => {
    const part = seed()
    const wrapper = mount(NetworkInspectorSection, { props: { part } })
    expect(wrapper.text()).toContain('Offline')
    expect(wrapper.get('button[aria-label="Disconnect"]').attributes('disabled')).toBeDefined()
  })

  it('shows router, IP, signal and packets, and Disconnect cuts the link', async () => {
    const part = seed()
    const sim = useSimulationStore()
    sim.status = 'running'
    useNetworkStore().state = {
      routers: [{ id: 'router-1', ssid: 'HomeNet', enabled: true, connected: 1, outage: null }],
      stations: [
        {
          id: 'esp-1',
          status: 'connected',
          routerId: 'router-1',
          ssid: 'HomeNet',
          ip: '192.168.4.2',
          rssiDbm: -58,
          packetsIn: 12,
          packetsOut: 7,
          linkCut: false,
        },
      ],
      topics: [],
      clients: [],
    }
    const cut = vi.spyOn(sim, 'setStationLinkCut').mockResolvedValue(true)
    const wrapper = mount(NetworkInspectorSection, { props: { part } })

    expect(wrapper.text()).toContain('HomeNet')
    expect(wrapper.text()).toContain('192.168.4.2')
    expect(wrapper.text()).toContain('-58 dBm')
    expect(wrapper.get('[data-testid="packets"]').text()).toBe('12 / 7')

    const sw = wrapper.get('button[aria-label="Disconnect"]')
    expect(sw.attributes('disabled')).toBeUndefined()
    await sw.trigger('click')
    expect(cut).toHaveBeenCalledWith('esp-1', true)
  })

  it('appears in the part inspector only for Wi-Fi boards', () => {
    const part = seed()
    const project = useProjectStore()
    project.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })
    const esp = mount(PartInspector, { props: { part } })
    expect(esp.find('section[aria-label="Network"]').exists()).toBe(true)
    const led = mount(PartInspector, {
      props: { part: project.project.parts.find((p) => p.id === 'led-1')! },
    })
    expect(led.find('section[aria-label="Network"]').exists()).toBe(false)
  })
})
