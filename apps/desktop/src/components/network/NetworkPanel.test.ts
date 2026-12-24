import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { SimNetworkState } from '@/sim/simTypes'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import NetworkPanel from './NetworkPanel.vue'

function mountPanel() {
  return mount(TooltipProvider, {
    slots: { default: NetworkPanel },
    global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
    attachTo: document.body,
  })
}

const S = 1_000_000_000n

const fakeState: SimNetworkState = {
  routers: [{ id: 'router-1', ssid: 'HomeNet', enabled: true, connected: 1, outage: null }],
  stations: [
    {
      id: 'esp-1',
      status: 'connected',
      routerId: 'router-1',
      ssid: 'HomeNet',
      ip: '192.168.4.2',
      rssiDbm: -58,
      packetsIn: 3,
      packetsOut: 5,
      linkCut: false,
    },
    {
      id: 'pico-1',
      status: 'connecting',
      routerId: null,
      ssid: null,
      ip: null,
      rssiDbm: null,
      packetsIn: 0,
      packetsOut: 0,
      linkCut: false,
    },
  ],
  topics: [
    {
      topic: 'home/kitchen/temp',
      payload: '21.5',
      retained: true,
      atNs: 12n * S + 4n * (S / 10n),
      count: 2,
    },
    { topic: 'home/door', payload: 'open', retained: false, atNs: 3n * S, count: 1 },
  ],
  clients: ['esp-1'],
}

function seedProject() {
  const project = useProjectStore()
  project.run('add_part', { id: 'router-1', partId: 'wifi_router', name: 'Router 1' })
  project.run('add_part', { id: 'esp-1', partId: 'esp32_devkit_v1', name: 'ESP32 1' })
  project.run('add_part', { id: 'pico-1', partId: 'pico_w', name: 'Pico W 1' })
  project.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })
}

function goLive(state: SimNetworkState = fakeState) {
  const sim = useSimulationStore()
  sim.status = 'running'
  useNetworkStore().state = state
  return sim
}

describe('NetworkPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
  })

  it('lists project routers and Wi-Fi devices offline when not running', () => {
    seedProject()
    const wrapper = mountPanel()

    const routers = wrapper.findAll('[data-testid="router-row"]')
    expect(routers).toHaveLength(1)
    expect(routers[0]!.text()).toContain('Cirku')
    expect(routers[0]!.text()).toContain('0 connected')

    const devices = wrapper.findAll('[data-testid="device-row"]')
    expect(devices.map((d) => d.text())).toEqual([
      expect.stringContaining('ESP32 1'),
      expect.stringContaining('Pico W 1'),
    ])
    expect(devices[0]!.find('[data-status]').attributes('data-status')).toBe('offline')
    expect(wrapper.text()).toContain('Run the simulation to see topics')
    expect(wrapper.text()).toContain('mqtt://broker.cirku.local:1883')
    wrapper.unmount()
  })

  it('shows live routers, device status, IP, signal and the topic tree', async () => {
    seedProject()
    goLive()
    const wrapper = mountPanel()

    const router = wrapper.get('[data-testid="router-row"]')
    expect(router.text()).toContain('HomeNet')
    expect(router.text()).toContain('1 connected')

    const devices = wrapper.findAll('[data-testid="device-row"]')
    expect(devices[0]!.find('[data-status]').attributes('data-status')).toBe('connected')
    expect(devices[0]!.text()).toContain('192.168.4.2')
    expect(devices[0]!.text()).toContain('-58 dBm')
    expect(devices[1]!.find('[data-status]').attributes('data-status')).toBe('connecting')

    const tree = wrapper.get('[role="tree"]')
    const items = tree.findAll('[role="treeitem"]').map((i) => i.attributes('aria-label'))
    expect(items).toEqual(['home', 'home/door', 'home/kitchen', 'home/kitchen/temp'])
    const temp = tree.get('[aria-label="home/kitchen/temp"]')
    expect(temp.text()).toContain('21.5')
    expect(temp.text()).toContain('retained')
    expect(temp.text()).toContain('00:12.4')
    wrapper.unmount()
  })

  it('Publish sends topic, message, QoS and retained to the simulation store', async () => {
    seedProject()
    const sim = goLive()
    const publish = vi.spyOn(sim, 'mqttPublish').mockResolvedValue(true)
    const wrapper = mountPanel()

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Publish…')!
      .trigger('click')
    await wrapper.get('input[aria-label="Topic"]').setValue('home/lamp')
    await wrapper.get('input[aria-label="Message"]').setValue('on')
    await wrapper.get('[role="radio"][aria-checked="false"]').trigger('click')
    await wrapper.get('button[aria-label="Retained"]').trigger('click')
    await wrapper.get('form[aria-label="Publish a message"]').trigger('submit')

    expect(publish).toHaveBeenCalledWith('home/lamp', 'on', 1, true)
    wrapper.unmount()
  })

  it('Outage "Turn off now" and "At mm:ss" schedule the router outage', async () => {
    seedProject()
    const sim = goLive()
    const schedule = vi.spyOn(sim, 'scheduleRouterOutage').mockResolvedValue(true)
    const wrapper = mountPanel()

    await wrapper.get('button[aria-label="Outage for HomeNet"]').trigger('click')
    await wrapper.get('input[aria-label="Outage length in seconds"]').setValue('15')
    const nowBtn = wrapper.findAll('button').find((b) => b.text() === 'Turn off now')!
    await nowBtn.trigger('click')
    expect(schedule).toHaveBeenLastCalledWith('router-1', null, 15)

    await wrapper.get('button[aria-label="Outage for HomeNet"]').trigger('click')
    await wrapper.get('input[aria-label="Outage start time (mm:ss)"]').setValue('01:30')
    await wrapper.get('input[aria-label="Scheduled outage length in seconds"]').setValue('10')
    const atBtn = wrapper.findAll('button').find((b) => b.text() === 'Schedule')!
    await atBtn.trigger('click')
    expect(schedule).toHaveBeenLastCalledWith('router-1', 90, 10)
    wrapper.unmount()
  })

  it('shows an active outage and turns the router back on', async () => {
    seedProject()
    const sim = goLive({
      ...fakeState,
      routers: [
        {
          id: 'router-1',
          ssid: 'HomeNet',
          enabled: false,
          connected: 0,
          outage: { startNs: 30n * S, endNs: 40n * S, active: true },
        },
      ],
    })
    const enable = vi.spyOn(sim, 'setRouterEnabled').mockResolvedValue(true)
    const wrapper = mountPanel()

    expect(wrapper.get('[data-testid="outage-state"]').text()).toBe('Off until 00:40')
    await wrapper.get('button[aria-label="Turn HomeNet back on"]').trigger('click')
    expect(enable).toHaveBeenCalledWith('router-1', true)
    wrapper.unmount()
  })

  it('explains a board that finds no router, with a link to the manual (10.11)', () => {
    seedProject()
    goLive({
      ...fakeState,
      stations: [fakeState.stations[0]!, { ...fakeState.stations[1]!, status: 'no_ap' }],
    })
    const wrapper = mountPanel()
    expect(wrapper.text()).toContain('No router found')
    expect(wrapper.findAll('[data-testid="manual-link"]')).toHaveLength(1)
    wrapper.unmount()
  })
})
