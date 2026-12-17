import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { SimNetworkState } from '@/sim/simTypes'
import { DASHBOARD_WIDGET_MIME } from '@/services/dashboard'
import { useEditorStore } from '@/stores/editor'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import DashboardView from './DashboardView.vue'

function network(topics: Record<string, string>, atSec = 1, count = 1): SimNetworkState {
  return {
    routers: [],
    stations: [],
    clients: [],
    topics: Object.entries(topics).map(([topic, payload]) => ({
      topic,
      payload,
      retained: false,
      atNs: BigInt(Math.round(atSec * 1e9)),
      count,
    })),
  }
}

function dropData(type: string) {
  return {
    types: [DASHBOARD_WIDGET_MIME],
    getData: (mime: string) => (mime === DASHBOARD_WIDGET_MIME ? type : ''),
    dropEffect: 'none',
  }
}

describe('DashboardView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('drops a palette widget onto the grid as an undoable command', async () => {
    const projectStore = useProjectStore()
    const wrapper = mount(DashboardView, { attachTo: document.body })
    const grid = wrapper.get('[data-testid="dashboard-grid"]')

    // jsdom has no layout: columns fall back to 80 px, rows are 60 px.
    await grid.trigger('dragover', { dataTransfer: dropData('gauge') })
    await grid.trigger('drop', { dataTransfer: dropData('gauge'), clientX: 170, clientY: 130 })

    expect(projectStore.project.dashboard?.widgets).toEqual([
      expect.objectContaining({ id: 'gauge-1', type: 'gauge', x: 2, y: 2, w: 3, h: 3 }),
    ])
    expect(wrapper.findAll('[data-testid="dashboard-widget"]')).toHaveLength(1)
    expect(useEditorStore().selectedDashboardWidgetId).toBe('gauge-1')

    projectStore.undo()
    expect(projectStore.project.dashboard).toBeUndefined()
    wrapper.unmount()
  })

  it('edits settings of the selected widget and deletes it with the Delete key', async () => {
    const projectStore = useProjectStore()
    const wrapper = mount(DashboardView, { attachTo: document.body })
    await wrapper.get('button[data-widget-type="gauge"]').trigger('click')

    const settings = wrapper.get('[data-testid="dashboard-settings"]')
    const topic = settings.get<HTMLInputElement>('input[aria-label="MQTT topic"]')
    await topic.setValue('home/temp')
    await topic.trigger('change')
    const field = settings.get<HTMLInputElement>('input[aria-label="JSON field"]')
    await field.setValue('data.raw')
    await field.trigger('change')
    const max = settings.get<HTMLInputElement>('input[aria-label="Max"]')
    await max.setValue('40')
    await max.trigger('change')

    expect(projectStore.project.dashboard?.widgets[0]).toMatchObject({
      topic: 'home/temp',
      field: 'data.raw',
      max: 40,
    })

    await wrapper.get('[aria-label="Dashboard grid"]').trigger('keydown', { key: 'Delete' })
    expect(projectStore.project.dashboard).toBeUndefined()
    wrapper.unmount()
  })

  it('moves a widget by dragging and locks layout edits while running', async () => {
    const projectStore = useProjectStore()
    projectStore.run('add_dashboard_widget', {
      id: 'v1',
      type: 'value_tile',
      x: 0,
      y: 0,
      w: 3,
      h: 2,
    })
    const wrapper = mount(DashboardView, { attachTo: document.body })
    const card = wrapper.get('[data-widget-id="v1"]')
    await card.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10 })
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 170, clientY: 130 }))
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 170, clientY: 130 }))
    expect(projectStore.project.dashboard?.widgets[0]).toMatchObject({ x: 2, y: 2 })

    useSimulationStore().status = 'running'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button[data-widget-type="gauge"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[aria-label="Resize widget"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders live values from the network store and placeholders when stopped', async () => {
    const projectStore = useProjectStore()
    projectStore.run('add_dashboard_widget', {
      id: 'g1',
      type: 'gauge',
      x: 0,
      y: 0,
      w: 3,
      h: 3,
      topic: 'home/temp',
      field: 'temp',
      min: 0,
      max: 50,
    })
    projectStore.run('add_dashboard_widget', {
      id: 'v1',
      type: 'value_tile',
      x: 3,
      y: 0,
      w: 3,
      h: 2,
      topic: 'home/hum',
      unit: '%',
    })
    projectStore.run('add_dashboard_widget', {
      id: 'c1',
      type: 'line_chart',
      x: 0,
      y: 3,
      w: 6,
      h: 4,
      topic: 'home/hum',
      windowSec: 60,
    })
    const wrapper = mount(DashboardView)
    const valueOf = (id: string) =>
      wrapper.get(`[data-widget-id="${id}"] [data-testid="widget-value"]`).text()

    expect(valueOf('g1')).toBe('—')
    expect(valueOf('v1')).toBe('—')
    expect(valueOf('c1')).toBe('—')

    const simStore = useSimulationStore()
    const networkStore = useNetworkStore()
    simStore.status = 'running'
    simStore.simTimeNs = 3_000_000_000n
    networkStore.apply(network({ 'home/temp': '{"temp":25}', 'home/hum': '40' }, 1, 1), [])
    networkStore.apply(network({ 'home/temp': '{"temp":25}', 'home/hum': '45.5' }, 2, 2), [])
    await wrapper.vm.$nextTick()

    expect(valueOf('g1')).toBe('25')
    expect(wrapper.find('[data-widget-id="g1"] [data-testid="gauge-arc"]').exists()).toBe(true)
    expect(valueOf('v1')).toBe('45.5')
    expect(wrapper.get('[data-widget-id="v1"]').text()).toContain('%')
    expect(valueOf('c1')).toBe('45.5')
    const line = wrapper.get('[data-widget-id="c1"] [data-testid="chart-line"]')
    expect(line.attributes('points')?.split(' ')).toHaveLength(2)
  })

  it('switch publishes ON then OFF while running', async () => {
    const projectStore = useProjectStore()
    projectStore.run('add_dashboard_widget', {
      id: 's1',
      type: 'switch',
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      title: 'Lamp',
      topic: 'home/lamp/state',
      publishTopic: 'home/lamp/set',
      onPayload: 'ON',
      offPayload: 'OFF',
    })
    const simStore = useSimulationStore()
    const publish = vi.spyOn(simStore, 'mqttPublish').mockResolvedValue(true)
    const wrapper = mount(DashboardView)
    const sw = wrapper.get('[data-testid="dashboard-switch"]')
    expect(sw.attributes('disabled')).toBeDefined()

    simStore.status = 'running'
    await wrapper.vm.$nextTick()
    await sw.trigger('click')
    expect(publish).toHaveBeenLastCalledWith('home/lamp/set', 'ON', 0, false)
    await wrapper.vm.$nextTick()
    expect(sw.attributes('aria-checked')).toBe('true')
    await sw.trigger('click')
    expect(publish).toHaveBeenLastCalledWith('home/lamp/set', 'OFF', 0, false)

    // State follows the state topic when a device reports it.
    useNetworkStore().apply(network({ 'home/lamp/state': 'ON' }), [])
    await wrapper.vm.$nextTick()
    expect(sw.attributes('aria-checked')).toBe('true')
  })
})
