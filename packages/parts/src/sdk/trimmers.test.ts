import { describe, expect, it } from 'vitest'
import { partCatalog } from '../index'
import { PROPERTY_META } from '../propertyMeta'
import { partControlSchema } from './controls'
import {
  formatTrimmerValue,
  isTrimmerProperty,
  knobControls,
  PART_TRIMMERS,
  trimmerRatio,
  trimmersOf,
  trimmerValue,
  trimmerValueAt,
} from './trimmers'

const all = Object.entries(PART_TRIMMERS).flatMap(([id, list]) => list.map((t) => ({ id, t })))

describe('onboard potentiometers', () => {
  it.each(all)('$id $t.id turns a real property inside its travel', ({ id, t }) => {
    const manifest = partCatalog.get(id)!
    const start = manifest.properties?.[t.property]
    expect(start).toBe(t.fallback)
    expect(t.fallback).toBeGreaterThanOrEqual(t.min)
    expect(t.fallback).toBeLessThanOrEqual(t.max)
    expect(PROPERTY_META[t.property]?.kind).toBe('number')
  })

  it.each(all)('$id $t.id goes end to end and back', ({ t }) => {
    expect(trimmerValueAt(t, 0)).toBe(t.min)
    expect(trimmerValueAt(t, 1)).toBe(t.max)
    let last = -Infinity
    for (let r = 0; r <= 1.0001; r += 0.05) {
      const v = trimmerValueAt(t, r)
      expect(v).toBeGreaterThanOrEqual(last)
      expect(Math.abs(trimmerRatio(t, v) - Math.min(1, r))).toBeLessThan(0.03)
      last = v
    }
  })

  it('uses the part’s own value first, then the default', () => {
    const [t] = trimmersOf('buck_lm2596')
    expect(trimmerValue(t!, { vout: 9 }, { vout: 5 })).toBe(9)
    expect(trimmerValue(t!, {}, { vout: 7 })).toBe(7)
    expect(trimmerValue(t!, { vout: 'x' })).toBe(5)
  })

  it('shows readable values', () => {
    expect(formatTrimmerValue(trimmersOf('ldr_module')[0]!, 0.35)).toBe('35 %')
    expect(formatTrimmerValue(trimmersOf('ir_obstacle')[0]!, 0.2)).toBe('20 cm')
  })

  it('gives a copy of a module the same screws, and nothing else', () => {
    const copy = { behaviour: 'based_on:pir_hcsr501' }
    expect(trimmersOf('custom_mine', copy).map((t) => t.id)).toEqual(['sensitivity', 'delay'])
    expect(isTrimmerProperty('custom_mine', copy, 'delay_s')).toBe(true)
    expect(isTrimmerProperty('pir_hcsr501', null, 'fov_deg')).toBe(false)
    expect(trimmersOf('dht22')).toEqual([])
  })

  it('finds the sliders that sit on the board', () => {
    const slider = (id: string, spot?: unknown) =>
      partControlSchema.parse({ kind: 'slider', id, label: id, min: 0, max: 1, start: 0, spot })
    const spot = { featureId: 'rv1', position: [0, 0, 0], sizeMm: [6, 6], rotationDeg: 0 }
    expect(knobControls([slider('a'), slider('b', spot)]).map((c) => c.id)).toEqual(['b'])
  })
})
