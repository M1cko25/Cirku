import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Wire } from '@cirku/project-format'
import WireInspector from './WireInspector.vue'

function wire(style?: 'curved' | 'straight' | 'bent'): Wire {
  return {
    id: 'w1',
    from: { partInstanceId: 'a', pinId: 'D7' },
    to: { partInstanceId: 'b', pinId: 'a1' },
    color: '#eab308',
    bends: [],
    ...(style ? { style } : {}),
  }
}

describe('WireInspector Male/Female switch (solderless jumpers)', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows the Ends switch for curved (default) wires', () => {
    const w = mount(WireInspector, { props: { wire: wire() } })
    expect(w.find('[data-testid="wire-ends"]').exists()).toBe(true)
    expect(w.text()).toContain('Male')
  })

  it.each(['straight', 'bent'] as const)('hides the Ends switch for %s wires', (style) => {
    const w = mount(WireInspector, { props: { wire: wire(style) } })
    expect(w.find('[data-testid="wire-ends"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Female')
  })
})
