import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { SimPacketRow } from '@/sim/simTypes'
import { useEditorStore } from '@/stores/editor'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import StatusBar from './StatusBar.vue'

function mountBar() {
  return mount(TooltipProvider, {
    slots: { default: StatusBar },
    global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
  })
}

const row = (seq: number, real: boolean): SimPacketRow => ({
  seq,
  sentNs: 0n,
  deliveredNs: 1n,
  from: 'a',
  to: 'b',
  type: 'HTTP',
  summary: '',
  size: 1,
  retransmits: 0,
  detail: { real },
})

describe('StatusBar Real network chip', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows only while running with the switch on, counts real rows, opens the Network panel', async () => {
    const project = useProjectStore()
    const sim = useSimulationStore()
    const wrapper = mountBar()
    expect(wrapper.find('[data-testid="status-real-network"]').exists()).toBe(false)

    project.run('set_real_network', {
      enabled: true,
      defaultRoute: 'real',
      hosts: [],
      secretNames: [],
    })
    expect(wrapper.find('[data-testid="status-real-network"]').exists()).toBe(false)

    sim.status = 'running'
    useNetworkStore().packets = [row(1, true), row(2, false), row(3, true)]
    await wrapper.vm.$nextTick()
    const chip = wrapper.get('[data-testid="status-real-network"]')
    expect(chip.text()).toContain('Real network · 2')

    const editor = useEditorStore()
    editor.setLeftCollapsed(true)
    await chip.trigger('click')
    expect(editor.activeLeftTab).toBe('network')
    expect(editor.leftCollapsed).toBe(false)
  })
})
