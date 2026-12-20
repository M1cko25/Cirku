import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useRealNetStore } from '@/stores/realNet'
import type { SimPacketRow } from '@/sim/simTypes'
import RealNetworkSection from './RealNetworkSection.vue'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@cirku/ui', async (orig) => ({
  ...(await orig<typeof import('@cirku/ui')>()),
  isTauri: () => true,
}))

function setup() {
  const project = useProjectStore()
  const wrapper = mount(RealNetworkSection, { attachTo: document.body })
  return { project, wrapper }
}

const realRow: SimPacketRow = {
  seq: 1,
  sentNs: 0n,
  deliveredNs: 1n,
  from: 'esp-1',
  to: 'myapp.com:443',
  type: 'HTTP',
  summary: 'POST /r',
  size: 10,
  retransmits: 0,
  detail: { method: 'POST', url: 'https://myapp.com/r', real: true },
}

describe('RealNetworkSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    invoke.mockReset()
    invoke.mockResolvedValue([])
  })

  it('is off by default and the switch saves through set_real_network', async () => {
    const { project, wrapper } = setup()
    expect(wrapper.find('[data-testid="host-table"]').exists()).toBe(false)
    await wrapper.get('[data-testid="real-network-switch"]').trigger('click')
    expect(project.project.realNetwork?.enabled).toBe(true)
    expect(wrapper.find('[data-testid="host-table"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="host-row-default"]').text()).toContain('Everything else')
    wrapper.unmount()
  })

  it('adds a host by hand and changes its route', async () => {
    const { project, wrapper } = setup()
    project.run('set_real_network', {
      enabled: true,
      defaultRoute: 'real',
      hosts: [],
      secretNames: [],
    })
    await flushPromises()
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('Add host'))!
      .trigger('click')
    await wrapper.get('input[aria-label="New host"]').setValue('http://LocalHost:3000/x')
    await wrapper.get('form').trigger('submit')
    expect(project.project.realNetwork?.hosts).toEqual([{ host: 'localhost:3000', route: 'real' }])

    await wrapper.get('select[aria-label="Route for localhost:3000"]').setValue('mock')
    expect(project.project.realNetwork?.hosts[0]?.route).toBe('mock')
    wrapper.unmount()
  })

  it('lists hosts the firmware used, from packet rows with detail.real', async () => {
    const { project, wrapper } = setup()
    project.run('set_real_network', {
      enabled: true,
      defaultRoute: 'real',
      hosts: [],
      secretNames: [],
    })
    useNetworkStore().packets = [realRow]
    await flushPromises()
    const row = wrapper.get('[data-testid="host-row"]')
    expect(row.text()).toContain('myapp.com')
    expect(row.text()).toContain('HTTPS')
    wrapper.unmount()
  })

  it('sends a secret value to the keychain and only saves its name in the project', async () => {
    const { project, wrapper } = setup()
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('Add secret'))!
      .trigger('click')
    await wrapper.get('input[aria-label="Secret name"]').setValue('plant_api_key')
    await wrapper.get('input[aria-label="Secret value"]').setValue('s3cr3t')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('realnet_secret_set', {
      projectId: project.project.id,
      name: 'PLANT_API_KEY',
      value: 's3cr3t',
    })
    expect(project.project.realNetwork?.secretNames).toEqual(['PLANT_API_KEY'])
    expect(JSON.stringify(project.project)).not.toContain('s3cr3t')
    const value = wrapper.get('input[aria-label="Value of PLANT_API_KEY"]')
    expect(value.attributes('type')).toBe('password')
    await wrapper.get('button[aria-label="Show PLANT_API_KEY"]').trigger('click')
    expect(wrapper.get('input[aria-label="Value of PLANT_API_KEY"]').attributes('type')).toBe(
      'text',
    )
    wrapper.unmount()
  })

  it('rejects a bad secret name', async () => {
    const { wrapper } = setup()
    await wrapper
      .findAll('button')
      .find((b) => b.text().includes('Add secret'))!
      .trigger('click')
    await wrapper.get('input[aria-label="Secret name"]').setValue('1 bad')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain('capital letters')
    expect(invoke).not.toHaveBeenCalledWith('realnet_secret_set', expect.anything())
    wrapper.unmount()
  })

  it('shows the banner for a project from someone else until the switch is turned on', async () => {
    const { wrapper } = setup()
    useRealNetStore().foreignBanner = true
    await flushPromises()
    expect(wrapper.get('[data-testid="real-network-banner"]').text()).toContain(
      'came from someone else',
    )
    await wrapper.get('[data-testid="real-network-switch"]').trigger('click')
    expect(wrapper.find('[data-testid="real-network-banner"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
