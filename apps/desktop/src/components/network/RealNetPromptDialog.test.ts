import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { RealNetAnswer, RealNetPermissionRequest } from '@/services/realNet/realNetHost'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import RealNetPromptDialog from './RealNetPromptDialog.vue'

type Prompt = (req: RealNetPermissionRequest) => Promise<RealNetAnswer>
const registered = vi.hoisted(() => ({ prompt: null as Prompt | null }))
vi.mock('@/services/realNet/realNetSession', () => ({
  setRealNetPrompt: (p: Prompt | null) => (registered.prompt = p),
}))

function setup() {
  const project = useProjectStore()
  project.run('add_part', { id: 'esp-1', partId: 'esp32_devkit_v1', name: 'plant' })
  useSimulationStore().status = 'running'
  return mount(RealNetPromptDialog, { attachTo: document.body })
}

const req = (host: string, kind: RealNetPermissionRequest['kind']) => ({
  stationId: 'esp-1',
  host,
  kind,
})

function button(label: string): HTMLButtonElement {
  return [...document.body.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label,
  ) as HTMLButtonElement
}

describe('RealNetPromptDialog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
    registered.prompt = null
  })

  it('registers as the prompt, lists waiting hosts and answers Always', async () => {
    const wrapper = setup()
    expect(registered.prompt).not.toBeNull()
    const a = registered.prompt!(req('myapp.com', 'HTTPS'))
    const b = registered.prompt!(req('broker.hivemq.com:1883', 'MQTT'))
    await flushPromises()

    expect(document.body.textContent).toContain('plant wants to reach the internet')
    const hosts = document.body.querySelector('[data-testid="real-net-hosts"]')!.textContent
    expect(hosts).toContain('myapp.com')
    expect(hosts).toContain('(HTTPS)')
    expect(hosts).toContain('broker.hivemq.com:1883')
    expect(hosts).toContain('(MQTT)')

    button('Always for this project').click()
    await expect(a).resolves.toBe('always')
    await expect(b).resolves.toBe('always')
    wrapper.unmount()
  })

  it('Block and Allow once answer the waiting request', async () => {
    const wrapper = setup()
    const blocked = registered.prompt!(req('myapp.com', 'HTTPS'))
    await flushPromises()
    button('Block').click()
    await expect(blocked).resolves.toBe('block')

    const once = registered.prompt!(req('myapp.com', 'HTTPS'))
    await flushPromises()
    button('Allow once').click()
    await expect(once).resolves.toBe('once')
    wrapper.unmount()
  })

  it('blocks whoever is waiting when the simulation stops', async () => {
    const wrapper = setup()
    const waiting = registered.prompt!(req('myapp.com', 'HTTPS'))
    await flushPromises()
    useSimulationStore().status = 'idle'
    await expect(waiting).resolves.toBe('block')
    wrapper.unmount()
  })
})
