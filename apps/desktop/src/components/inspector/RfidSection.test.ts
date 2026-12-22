// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import RfidSection from './RfidSection.vue'

describe('RfidSection', () => {
  beforeEach(() => setActivePinia(createPinia()))

  function setup(readers = 1) {
    const project = useProjectStore()
    project.run('add_part', { id: 'card', partId: 'rfid_card', name: 'Card 1' })
    for (let i = 1; i <= readers; i++) {
      project.run('add_part', { id: `r${i}`, partId: 'rfid_rc522', name: `RC522 ${i}` })
    }
    const wrapper = (id: string) =>
      mount(RfidSection, { props: { part: project.project.parts.find((p) => p.id === id)! } })
    return { project, sim: useSimulationStore(), wrapper }
  }
  const uidOf = (project: ReturnType<typeof useProjectStore>) =>
    project.project.parts.find((p) => p.id === 'card')!.properties.uid

  it('saves a good UID tidied up, and shows a note for a bad one', async () => {
    const { project, wrapper } = setup()
    const w = wrapper('card')
    const input = w.get('input[aria-label="Card UID"]')
    expect((input.element as HTMLInputElement).value).toBe('DE AD BE EF')
    await input.setValue('a1:b2')
    await input.trigger('blur')
    expect(w.get('[role="alert"]').text()).toContain('4 or 7 bytes')
    expect(uidOf(project)).toBeUndefined()
    await input.setValue('a1:b2:c3:d4')
    await input.trigger('blur')
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(uidOf(project)).toBe('A1 B2 C3 D4')
  })

  it('Tap card needs a running simulation and a reader', async () => {
    const { wrapper } = setup(0)
    expect(wrapper('card').text()).toContain('Add an RC522 reader')
    setActivePinia(createPinia())
    const { wrapper: withReader } = setup(1)
    const tap = withReader('r1')
    expect(tap.text()).toContain('Run the simulation')
  })

  it('taps on the picked reader and holds the card', async () => {
    const { sim, wrapper } = setup(2)
    sim.status = 'running'
    const spy = vi.spyOn(sim, 'setRfidCard').mockResolvedValue()
    const w = wrapper('card')
    await w.get('select[aria-label="Reader"]').setValue('r2')
    await w
      .findAll('button')
      .find((b) => b.text() === 'Tap card')!
      .trigger('click')
    expect(spy).toHaveBeenLastCalledWith('card', { kind: 'tap', readerId: 'r2' })
    await w.get('[aria-label="Hold on reader"]').trigger('click')
    expect(spy).toHaveBeenLastCalledWith('card', { kind: 'hold', readerId: 'r2' })
  })

  it('the reader shows which card it sees', async () => {
    const { sim, wrapper } = setup()
    sim.status = 'running'
    const seen = (readings: Record<string, unknown>) => {
      sim.partVisualByPartId = { r1: { kind: 'sensor', readings } } as never
      return wrapper('r1').text()
    }
    expect(seen({ powered: false })).toContain('No power')
    expect(seen({ powered: true })).toContain('No card')
    expect(seen({ powered: true, cardId: 'card', cardUid: 'DE AD BE EF' })).toContain(
      'Card 1, DE AD BE EF',
    )
  })
})
