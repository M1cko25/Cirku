import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useEditorStore } from '@/stores/editor'
import ViewportContainer from './ViewportContainer.vue'

const stubs = {
  CirkuViewport: { template: '<div data-testid="viewport-3d" />' },
  Breadboard2DView: { template: '<div data-testid="breadboard-2d" />' },
  DashboardView: {
    props: { compact: Boolean },
    template: '<div data-testid="dashboard" :data-compact="String(!!compact)" />',
  },
  ViewportCameraBar: true,
  ViewportHintBar: true,
  ViewportToolbar: true,
}

function mountContainer() {
  return mount(ViewportContainer, { global: { stubs } })
}

describe('ViewportContainer view modes (5.6)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('Split shows 3D on the left and breadboard or dashboard on the right', async () => {
    const editorStore = useEditorStore()
    editorStore.setViewMode('split')
    const wrapper = mountContainer()
    expect(wrapper.find('[data-testid="viewport-3d"]').exists()).toBe(true)
    const right = wrapper.get('[data-testid="split-right-pane"]')
    expect(right.find('[data-testid="breadboard-2d"]').exists()).toBe(true)

    const toggle = right.get('[aria-label="Split right side"]')
    await toggle.findAll('button')[1]!.trigger('click')
    expect(editorStore.splitRight).toBe('dashboard')
    expect(right.find('[data-testid="breadboard-2d"]').exists()).toBe(false)
    expect(right.get('[data-testid="dashboard"]').attributes('data-compact')).toBe('true')
    expect(wrapper.find('[data-testid="viewport-3d"]').exists()).toBe(true)
  })

  it('Dashboard view shows only the full dashboard', () => {
    useEditorStore().setViewMode('dashboard')
    const wrapper = mountContainer()
    expect(wrapper.find('[data-testid="viewport-3d"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="breadboard-2d"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="dashboard"]').attributes('data-compact')).toBe('false')
  })
})
