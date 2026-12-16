import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PartCard from './PartCard.vue'
import type { CatalogPartItem } from '@/types/parts'

const part: CatalogPartItem = {
  id: 'custom_motion',
  name: 'My motion sensor',
  displayName: 'My motion sensor',
  category: 'sensors',
  group: 'sensors',
  fidelity: 'behavioural',
  pinCount: 0,
  pins: [],
  properties: {},
  custom: { badge: 'Custom', source: 'local' },
}

describe('PartCard', () => {
  it('Enter on the card places the part', async () => {
    const wrapper = mount(PartCard, { props: { part, visibility: 'only-me' } })
    await wrapper.find('article').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('quickPlace')).toEqual([['custom_motion']])
  })

  it('Enter on the visibility button does not place the part', async () => {
    const wrapper = mount(PartCard, { props: { part, visibility: 'only-me' } })
    await wrapper.find('[data-testid="part-visibility"]').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('quickPlace')).toBeUndefined()
  })

  it('shows the Changed badge only for a cloud part edited since its upload', () => {
    const changed = mount(PartCard, { props: { part, visibility: 'public', changed: true } })
    expect(changed.find('[data-testid="part-changed"]').text()).toBe('Changed')
    expect(changed.find('[data-testid="part-visibility"]').attributes('aria-label')).toBe(
      'Visibility of My motion sensor: Public, changed since upload',
    )
    const same = mount(PartCard, { props: { part, visibility: 'public', changed: false } })
    expect(same.find('[data-testid="part-changed"]').exists()).toBe(false)
  })

  it('hides the badge while uploading (the progress bar shows instead)', () => {
    const wrapper = mount(PartCard, {
      props: { part, visibility: 'public', changed: true, uploadProgress: 0.4 },
    })
    expect(wrapper.find('[data-testid="part-changed"]').exists()).toBe(false)
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true)
  })
})
