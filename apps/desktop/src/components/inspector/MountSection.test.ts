import { beforeEach, describe, expect, it } from 'vitest'
import { config, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { createPinia, setActivePinia } from 'pinia'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import PartInspector from './PartInspector.vue'
import MountSection from './MountSection.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

const T = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } as const

function setup() {
  const store = useProjectStore()
  store.run('add_part', { id: 'u', partId: 'uno', name: 'U2', transform: T })
  store.run('add_part', {
    id: 'm',
    partId: 'shield_motor_l293d',
    name: 'Motor shield 1',
    transform: T,
    mountOn: { hostId: 'u' },
  })
  store.run('add_part', {
    id: 'r',
    partId: 'shield_relay_4ch',
    name: 'Relay shield 1',
    transform: T,
    mountOn: { hostId: 'm' },
  })
  return store
}

describe('MountSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('shows where the board sits, the stack and the pins used with conflict dots', () => {
    const store = setup()
    const part = store.project.parts.find((p) => p.id === 'm')!
    const w = mount(MountSection, { props: { part } })
    expect(w.get('[data-testid="mount-mounted-on"]').text()).toContain('(U2)')
    expect(w.get('[data-testid="mount-stack"]').text().replace(/\s+/g, ' ')).toMatch(
      /relay.*motor.*uno/i,
    )
    expect(w.get('[data-pin="D4"]').attributes('data-conflict')).toBe('true')
    expect(w.get('[data-pin="D11"]').attributes('data-conflict')).toBe('false')
    expect(w.get('[data-testid="mount-conflict"]').text()).toContain('both use')
  })

  it('picks another layer of the stack', async () => {
    const store = setup()
    const editor = useEditorStore()
    const w = mount(MountSection, {
      props: { part: store.project.parts.find((p) => p.id === 'm')! },
    })
    await w.get('[data-layer="r"]').trigger('click')
    expect(editor.selectedPartId).toBe('r')
  })

  it('opens the Problems panel from a conflict', async () => {
    const store = setup()
    const editor = useEditorStore()
    const w = mount(MountSection, {
      props: { part: store.project.parts.find((p) => p.id === 'm')! },
    })
    await w.get('[data-testid="mount-open-problems"]').trigger('click')
    expect(editor.activeBottomTab).toBe('problems')
  })

  it('unmounts in one undoable step', async () => {
    const store = setup()
    const part = store.project.parts.find((p) => p.id === 'r')!
    const w = mount(MountSection, { props: { part } })
    await w.get('[data-testid="mount-unmount"]').trigger('click')
    expect(store.project.parts.find((p) => p.id === 'r')?.mount).toBeUndefined()
    store.undo()
    expect(store.project.parts.find((p) => p.id === 'r')?.mount).toEqual({
      hostId: 'm',
      header: 'arduino_r3',
    })
  })

  it('has no Unmount for a host and appears in the inspector only for stacked parts', () => {
    const store = setup()
    const host = mount(PartInspector, {
      props: { part: store.project.parts.find((p) => p.id === 'u')! },
    })
    expect(host.find('[data-testid="mount-section"]').exists()).toBe(true)
    expect(host.find('[data-testid="mount-unmount"]').exists()).toBe(false)
    const board = mount(PartInspector, {
      props: { part: store.project.parts.find((p) => p.id === 'r')! },
    })
    expect(board.find('[data-testid="mount-unmount"]').exists()).toBe(true)
    expect(
      board.get<HTMLInputElement>('input[aria-label="Position X (cm)"]').element.disabled,
    ).toBe(true)
    store.run('remove_part', { id: 'r' })
    store.run('remove_part', { id: 'm' })
    const lone = mount(PartInspector, {
      props: { part: store.project.parts.find((p) => p.id === 'u')! },
    })
    expect(lone.find('[data-testid="mount-section"]').exists()).toBe(false)
  })
})
