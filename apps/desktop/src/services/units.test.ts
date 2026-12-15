import { describe, expect, it } from 'vitest'
import { cmToMetres, formatCm, metresToCm, parseCmInput } from './units'

describe('units', () => {
  it('converts between metres and centimetres', () => {
    expect(metresToCm(0.092)).toBeCloseTo(9.2, 6)
    expect(cmToMetres(9.2)).toBeCloseTo(0.092, 6)
  })

  it('formats metres as centimetres with two decimals and no negative zero', () => {
    expect(formatCm(0.092)).toBe('9.20')
    expect(formatCm(-0.00001)).toBe('0.00')
    expect(formatCm(-0.125)).toBe('-12.50')
  })

  it('parses centimetre inputs to metres and rejects invalid strings', () => {
    expect(parseCmInput('9.20')).toBeCloseTo(0.092, 6)
    expect(parseCmInput(' -4.5 ')).toBeCloseTo(-0.045, 6)
    expect(parseCmInput('')).toBeNull()
    expect(parseCmInput('abc')).toBeNull()
    expect(parseCmInput('Infinity')).toBeNull()
  })
})
