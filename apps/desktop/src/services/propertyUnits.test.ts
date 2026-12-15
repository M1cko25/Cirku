import { describe, expect, it } from 'vitest'
import type { NumberPropertyMeta } from '@cirku/parts'
import {
  formatPropertyNumber,
  formatReadOnlyPropertyValue,
  formatRotationDeg,
  parsePropertyNumber,
  parseRotationDeg,
} from './propertyUnits'

const RESISTANCE: NumberPropertyMeta = {
  kind: 'number',
  label: 'Resistance',
  unit: 'Ω',
  min: 0,
}

const CAPACITANCE: NumberPropertyMeta = {
  kind: 'number',
  label: 'Capacitance',
  unit: 'F',
  min: 0,
}

const TONE: NumberPropertyMeta = {
  kind: 'number',
  label: 'Tone',
  unit: 'Hz',
  min: 1,
}

const MAX_CURRENT_MA: NumberPropertyMeta = {
  kind: 'number',
  label: 'Max current',
  unit: 'A',
  storageUnit: 'mA',
  storageToBaseFactor: 1e-3,
  min: 0,
}

const TOLERANCE: NumberPropertyMeta = {
  kind: 'number',
  label: 'Tolerance',
  unit: '%',
  storageToBaseFactor: 100,
  min: 0,
  max: 1,
}

const RANGE_MM: NumberPropertyMeta = {
  kind: 'number',
  label: 'Read range',
  unit: 'm',
  storageUnit: 'mm',
  storageToBaseFactor: 1e-3,
  min: 0,
}

describe('propertyUnits', () => {
  it('formats numbers with idiomatic electronics units and prefixes', () => {
    expect(formatPropertyNumber(10000, RESISTANCE)).toBe('10 kΩ')
    expect(formatPropertyNumber(4700, RESISTANCE)).toBe('4.7 kΩ')
    expect(formatPropertyNumber(220, RESISTANCE)).toBe('220 Ω')
    expect(formatPropertyNumber(1000000, RESISTANCE)).toBe('1 MΩ')
    expect(formatPropertyNumber(0.022, RESISTANCE)).toBe('22 mΩ')

    expect(formatPropertyNumber(1e-7, CAPACITANCE)).toBe('100 nF')
    expect(formatPropertyNumber(2.2e-6, CAPACITANCE)).toBe('2.2 µF')
    expect(formatPropertyNumber(0.001, CAPACITANCE)).toBe('1000 µF')
    expect(formatPropertyNumber(1e-11, CAPACITANCE)).toBe('10 pF')

    expect(formatPropertyNumber(2300, TONE)).toBe('2300 Hz')
    expect(formatPropertyNumber(38000, TONE)).toBe('38 kHz')
    expect(formatPropertyNumber(16000000, TONE)).toBe('16 MHz')

    expect(formatPropertyNumber(20, MAX_CURRENT_MA)).toBe('20 mA')
    expect(formatPropertyNumber(1500, MAX_CURRENT_MA)).toBe('1.5 A')

    expect(formatPropertyNumber(0.05, TOLERANCE)).toBe('5%')
    expect(formatPropertyNumber(50, RANGE_MM)).toBe('50 mm')
  })

  it('parses SI prefixes and unit suffixes accurately', () => {
    expect(parsePropertyNumber('4.7k', RESISTANCE)).toBe(4700)
    expect(parsePropertyNumber('10kΩ', RESISTANCE)).toBe(10000)
    expect(parsePropertyNumber('10 kOhm', RESISTANCE)).toBe(10000)
    expect(parsePropertyNumber('2.2M', RESISTANCE)).toBe(2_200_000)
    expect(parsePropertyNumber('220', RESISTANCE)).toBe(220)
    expect(parsePropertyNumber('470 Ω', RESISTANCE)).toBe(470)

    expect(parsePropertyNumber('100n', CAPACITANCE)).toBeCloseTo(1e-7, 12)
    expect(parsePropertyNumber('100 nF', CAPACITANCE)).toBeCloseTo(1e-7, 12)
    expect(parsePropertyNumber('2.2 µF', CAPACITANCE)).toBeCloseTo(2.2e-6, 12)
    expect(parsePropertyNumber('2.2 uF', CAPACITANCE)).toBeCloseTo(2.2e-6, 12)
    expect(parsePropertyNumber('47p', CAPACITANCE)).toBeCloseTo(4.7e-11, 14)

    expect(parsePropertyNumber('2300 Hz', TONE)).toBe(2300)
    expect(parsePropertyNumber('2.3k', TONE)).toBe(2300)
    expect(parsePropertyNumber('38 kHz', TONE)).toBe(38000)

    // Storage-scaled unit (mA stored as 20): bare number stays mA; explicit A scales to mA
    expect(parsePropertyNumber('25', MAX_CURRENT_MA)).toBe(25)
    expect(parsePropertyNumber('20 mA', MAX_CURRENT_MA)).toBe(20)
    expect(parsePropertyNumber('0.02 A', MAX_CURRENT_MA)).toBe(20)
    expect(parsePropertyNumber('500 µA', MAX_CURRENT_MA)).toBeCloseTo(0.5, 6)

    // Percentage stored as 0..1 fraction
    expect(parsePropertyNumber('1%', TOLERANCE)).toBeCloseTo(0.01, 6)
    expect(parsePropertyNumber('5', TOLERANCE)).toBeCloseTo(0.05, 6)

    // Metre vs milli disambiguation
    expect(parsePropertyNumber('50', RANGE_MM)).toBe(50)
    expect(parsePropertyNumber('50 mm', RANGE_MM)).toBe(50)
    expect(parsePropertyNumber('0.05 m', RANGE_MM)).toBe(50)
  })

  it('rejects invalid text, mismatched units, and out-of-range values', () => {
    expect(parsePropertyNumber('', RESISTANCE)).toBeNull()
    expect(parsePropertyNumber('abc', RESISTANCE)).toBeNull()
    expect(parsePropertyNumber('10 Hz', RESISTANCE)).toBeNull()
    expect(parsePropertyNumber('10 F', RESISTANCE)).toBeNull()
    expect(parsePropertyNumber('-100', RESISTANCE)).toBeNull()
    expect(parsePropertyNumber('0', TONE)).toBeNull()
    expect(parsePropertyNumber('150%', TOLERANCE)).toBeNull()
    expect(parsePropertyNumber('10k', TOLERANCE)).toBeNull()
  })

  it('formats read-only scalars, ranges, booleans, and RGB voltage maps', () => {
    expect(formatReadOnlyPropertyValue('TO-220', { kind: 'read-only', label: 'Package' })).toBe(
      'TO-220',
    )
    expect(formatReadOnlyPropertyValue(true, { kind: 'read-only', label: 'Wi-Fi' })).toBe('Yes')
    expect(
      formatReadOnlyPropertyValue(16000000, { kind: 'read-only', label: 'Clock', unit: 'Hz' }),
    ).toBe('16 MHz')
    expect(
      formatReadOnlyPropertyValue([-40, 80], {
        kind: 'read-only',
        label: 'Temperature range',
        unit: '°C',
      }),
    ).toBe('-40–80 °C')
    expect(
      formatReadOnlyPropertyValue(
        { r: 2, g: 3, b: 3 },
        { kind: 'read-only', label: 'Forward voltage', unit: 'V' },
      ),
    ).toBe('R 2 V · G 3 V · B 3 V')
  })

  it('formats and parses rotation degrees cleanly', () => {
    expect(formatRotationDeg(0)).toBe('0°')
    expect(formatRotationDeg(90)).toBe('90°')
    expect(formatRotationDeg(-90)).toBe('270°')
    expect(formatRotationDeg(360)).toBe('0°')

    expect(parseRotationDeg('90')).toBe(90)
    expect(parseRotationDeg('90°')).toBe(90)
    expect(parseRotationDeg('-45 deg')).toBe(-45)
    expect(parseRotationDeg('')).toBeNull()
    expect(parseRotationDeg('north')).toBeNull()
  })
})
