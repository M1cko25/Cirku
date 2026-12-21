import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { LogicVisualState } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { useSimulationStore } from '@/stores/simulation'
import LogicIcSection from './LogicIcSection.vue'

function chip(partId: string): PartInstance {
  return {
    id: 'u1',
    partId,
    name: 'U1',
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
  }
}

describe('LogicIcSection', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('draws the pinout with idle dots and no table values before the simulation runs', () => {
    const w = mount(LogicIcSection, { props: { part: chip('ic_74hc08') } })
    expect(w.findAll('[data-pin]')).toHaveLength(14)
    expect(w.get('[data-pin="1A"]').attributes('data-state')).toBe('idle')
    expect(w.get('[data-testid="logic-ic-readout"]').text()).toContain('Run the simulation')
    expect(w.find('[data-testid="logic-ic-power-note"]').exists()).toBe(false)
  })

  it('shows level dots, the gate table and a voltage readout while running', async () => {
    const sim = useSimulationStore()
    const visual: LogicVisualState = {
      kind: 'logic',
      powered: true,
      vcc: 5,
      pins: {
        '1A': { level: 'high', volts: 5 },
        '1B': { level: 'low', volts: 0 },
        '1Y': { level: 'low', volts: 0 },
        '2A': { level: 'floating', volts: null },
        '3Y': { level: 'high', volts: 4.98, problem: true },
        VCC: { level: 'high', volts: 5 },
        GND: { level: 'low', volts: 0 },
      },
    }
    sim.partVisualByPartId = { u1: visual }
    const w = mount(LogicIcSection, { props: { part: chip('ic_74hc08') } })
    expect(w.get('[data-pin="1A"]').attributes('data-state')).toBe('high')
    expect(w.get('[data-pin="1B"]').attributes('data-state')).toBe('low')
    expect(w.get('[data-pin="2A"]').attributes('data-state')).toBe('floating')
    expect(w.get('[data-pin="3Y"]').attributes('data-state')).toBe('problem')
    expect(w.get('[data-testid="logic-ic-gates"]').text()).toContain('A=1 B=0 → Y=0')

    await w.get('[data-pin="1Y"]').trigger('pointerenter')
    expect(w.get('[data-testid="logic-ic-readout"]').text()).toBe('1Y: 0.00 V, LOW')
    await w.get('[data-pin="1Y"]').trigger('pointerleave')
    expect(w.get('[data-testid="logic-ic-readout"]').text()).toContain('Hover a pin')
  })

  it('dims the drawing and says what to connect when the chip has no power', async () => {
    const sim = useSimulationStore()
    sim.partVisualByPartId = { u1: { kind: 'logic', powered: false, vcc: 0, pins: {} } }
    const w = mount(LogicIcSection, { props: { part: chip('ic_74hc08') } })
    await nextTick()
    expect(w.get('[data-testid="logic-ic-power-note"]').text()).toBe(
      'No power: connect pin 14 to VCC and pin 7 to GND',
    )
    expect(w.get('[data-testid="logic-ic-drawing"]').classes()).toContain('opacity-45')
  })

  it('shows the shift-register and latch strips on the 74HC595', () => {
    const sim = useSimulationStore()
    sim.partVisualByPartId = {
      u1: { kind: 'logic', powered: true, vcc: 5, pins: {}, shift: 0b00000011, latch: 0b10000000 },
    }
    const w = mount(LogicIcSection, { props: { part: chip('ic_74hc595') } })
    expect(w.findAll('[data-pin]')).toHaveLength(16)
    expect(w.find('[data-testid="logic-ic-gates"]').exists()).toBe(false)
    const on = (strip: string) =>
      w.findAll(`[data-testid="logic-ic-${strip}"] [data-on]`).map((b) => b.attributes('data-on'))
    expect(on('shift')).toEqual([
      'true',
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
    ])
    expect(on('latch')).toEqual([
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'true',
    ])
  })
})
