import { describe, expect, it } from 'vitest'
import { describeCpuBudget } from './cpuBudget'

const base = { boards: 3, speed: 1, realTimeRatio: 1, canLowerGraphics: true }

describe('CPU budget chip (7.3)', () => {
  it('shows boards and ratio, no tips while keeping up', () => {
    expect(describeCpuBudget(base)).toEqual({
      text: '3 boards · 1.0× real time',
      tone: 'ok',
      tips: [],
    })
  })

  it('says "1 board" and assumes the asked speed before the first measurement', () => {
    expect(describeCpuBudget({ ...base, boards: 1, speed: 2, realTimeRatio: 0 }).text).toBe(
      '1 board · 2.0× real time',
    )
  })

  it('turns amber with tips when it falls behind the requested speed', () => {
    const b = describeCpuBudget({ ...base, speed: 2, realTimeRatio: 1.1 })
    expect(b.tone).toBe('behind')
    expect(b.tips.join(' ')).toMatch(/Lower the speed/)
    expect(b.tips.join(' ')).toMatch(/Remove boards/)
    expect(b.tips.join(' ')).toMatch(/Graphics/)
  })

  it('a small shortfall is still fine', () => {
    expect(describeCpuBudget({ ...base, realTimeRatio: 0.95 }).tone).toBe('ok')
  })
})
