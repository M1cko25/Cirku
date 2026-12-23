import { createWaterItem, type WaterTank } from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import { addWaterL, formatLitres, waterItemReading } from './waterView'

const make = (kind: 'tank' | 'pot' | 'tap') => createWaterItem({ id: kind, kind, existing: [] })
const live = {
  litres: 0.42,
  ntu: 0,
  saltPpt: 0,
  soilMoisturePct: 61.6,
  leak: 'off',
  open: false,
} as const

describe('water in the World panel', () => {
  it('rounds litres to what matters', () => {
    expect([0.054, 0.5, 1.44, 12.34, 320.4].map(formatLitres)).toEqual([
      '0.05',
      '0.5',
      '1.4',
      '12.3',
      '320',
    ])
  })

  it('shows the start values, and the live ones while running', () => {
    expect(waterItemReading(make('tank'))).toBe('2.5 / 3.6 L')
    expect(waterItemReading(make('tank'), live)).toBe('0.42 / 3.6 L')
    expect(waterItemReading(make('pot'))).toBe('soil 30 %')
    expect(waterItemReading(make('pot'), live)).toBe('soil 62 %')
    expect(waterItemReading(make('tap'))).toBe('open')
    expect(waterItemReading(make('tap'), live)).toBe('closed')
  })

  it('"Add water" pours a tenth of the tank', () => {
    expect(addWaterL(make('tank') as WaterTank)).toBeCloseTo(0.36)
  })
})
