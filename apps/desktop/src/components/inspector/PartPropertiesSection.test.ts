import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { getCatalogPart } from '@/services/partsCatalog'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import PartPropertiesSection from './PartPropertiesSection.vue'

function mountRouter() {
  const store = useProjectStore()
  store.run('add_part', { id: 'router-1', partId: 'wifi_router', name: 'Router 1' })
  const wrapper = mount(PartPropertiesSection, {
    props: {
      part: store.project.parts[0]!,
      manifestProperties: getCatalogPart('wifi_router')?.properties ?? {},
      pinCount: 0,
      fidelity: 'behavioural',
    },
  })
  return { store, wrapper }
}

describe('PartPropertiesSection text properties', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('edits the router SSID and commits set_part_property (undoable)', async () => {
    const { store, wrapper } = mountRouter()
    const ssid = wrapper.get<HTMLInputElement>('input[aria-label="Network name (SSID)"]')
    expect(ssid.element.value).toBe('Cirku')

    await ssid.setValue('  HomeNet  ')
    await ssid.trigger('blur')
    expect(store.project.parts[0]?.properties.ssid).toBe('HomeNet')

    // Empty SSID is not allowed: reverts.
    await wrapper.setProps({ part: store.project.parts[0]! })
    await ssid.setValue('')
    await ssid.trigger('blur')
    expect(store.project.parts[0]?.properties.ssid).toBe('HomeNet')

    store.undo()
    expect(store.project.parts[0]?.properties.ssid).toBeUndefined()
  })

  it('masks the password with a reveal toggle and saves it', async () => {
    const { store, wrapper } = mountRouter()
    const pw = wrapper.get<HTMLInputElement>('input[aria-label="Password"]')
    expect(pw.attributes('type')).toBe('password')

    await wrapper.get('button[aria-label="Show Password"]').trigger('click')
    expect(pw.attributes('type')).toBe('text')
    await wrapper.get('button[aria-label="Hide Password"]').trigger('click')
    expect(pw.attributes('type')).toBe('password')

    await pw.setValue('secret123')
    await pw.trigger('keydown', { key: 'Enter' })
    await pw.trigger('blur')
    expect(store.project.parts[0]?.properties.password).toBe('secret123')
  })

  it('locks router settings while the simulation runs', async () => {
    const { wrapper } = mountRouter()
    useSimulationStore().status = 'running'
    await wrapper.vm.$nextTick()
    expect(
      wrapper.get('input[aria-label="Network name (SSID)"]').attributes('disabled'),
    ).toBeDefined()
    expect(wrapper.get('input[aria-label="Password"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('input[aria-label="Channel"]').attributes('disabled')).toBeDefined()
  })
})
