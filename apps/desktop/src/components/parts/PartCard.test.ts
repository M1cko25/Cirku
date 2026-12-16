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
})
