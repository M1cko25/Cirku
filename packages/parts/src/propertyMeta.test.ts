import { describe, expect, it } from 'vitest'
import { partCatalog } from './index'
import {
  getLedColorSwatch,
  getPropertyMeta,
  humanizePropertyKey,
  LED_COLOR_SWATCHES,
  PROPERTY_META,
  READ_ONLY_PROPERTY_KEYS,
} from './propertyMeta'

describe('propertyMeta', () => {
  it('covers every property key present across all part manifests', () => {
    const missing: string[] = []
    for (const manifest of partCatalog.values()) {
      for (const key of Object.keys(manifest.properties ?? {})) {
        if (!Object.hasOwn(PROPERTY_META, key)) {
          missing.push(`${manifest.id}.${key}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('returns human labels and typed kinds for key editable properties', () => {
    expect(getPropertyMeta('resistance', 1000)).toMatchObject({
      kind: 'number',
      label: 'Resistance',
      unit: 'Ω',
    })
    expect(getPropertyMeta('tone_hz', 2300)).toMatchObject({
      kind: 'number',
      label: 'Tone',
      unit: 'Hz',
    })
    expect(getPropertyMeta('forward_voltage', 2.0)).toMatchObject({
      kind: 'number',
      label: 'Forward voltage',
      unit: 'V',
    })
    expect(getPropertyMeta('max_current_ma', 20)).toMatchObject({
      kind: 'number',
      label: 'Max current',
      unit: 'A',
      storageUnit: 'mA',
    })
    expect(getPropertyMeta('capacitance', 1e-7)).toMatchObject({
      kind: 'number',
      label: 'Capacitance',
      unit: 'F',
    })
    expect(getPropertyMeta('polarized', true)).toMatchObject({
      kind: 'boolean',
      label: 'Polarized',
    })
    expect(getPropertyMeta('kind', 'active')).toMatchObject({
      kind: 'choice',
    })
    expect(getPropertyMeta('type', 'npn')).toMatchObject({
      kind: 'choice',
    })
    expect(getPropertyMeta('common', 'anode')).toMatchObject({
      kind: 'choice',
    })
    expect(getPropertyMeta('color', 'red')).toMatchObject({
      kind: 'color',
      label: 'Color',
    })
  })

  it('defines the 6 required LED color swatches', () => {
    expect(LED_COLOR_SWATCHES.map((s) => s.value)).toEqual([
      'red',
      'green',
      'blue',
      'yellow',
      'white',
      'orange',
    ])
    expect(getLedColorSwatch('blue')?.label).toBe('Blue')
    expect(getLedColorSwatch('GREEN')?.value).toBe('green')
    expect(getLedColorSwatch('purple')).toBeUndefined()
  })

  it('marks hardware facts and ratings as read-only', () => {
    for (const key of [
      'package',
      'model',
      'voltage_max',
      'vce_max',
      'ic_max_a',
      'max_current_a',
      'mcu',
      'clock_hz',
    ]) {
      expect(getPropertyMeta(key).kind).toBe('read-only')
      expect(READ_ONLY_PROPERTY_KEYS).toContain(key)
    }
  })

  it('makes the Wi-Fi router SSID and password editable text (password secret)', () => {
    expect(getPropertyMeta('ssid', 'Cirku')).toMatchObject({
      kind: 'text',
      label: 'Network name (SSID)',
    })
    const password = getPropertyMeta('password', '')
    expect(password).toMatchObject({ kind: 'text', secret: true, allowEmpty: true })
    expect(READ_ONLY_PROPERTY_KEYS).not.toContain('ssid')
    expect(READ_ONLY_PROPERTY_KEYS).not.toContain('password')
    // A non-string value is shown read-only.
    expect(getPropertyMeta('ssid', 42)).toEqual({ kind: 'read-only', label: 'Network name (SSID)' })
  })

  it('falls back to a plain read-only row for unknown keys', () => {
    expect(humanizePropertyKey('custom_gain_db')).toBe('Custom gain db')
    expect(getPropertyMeta('totally_unknown_key', 42)).toEqual({
      kind: 'read-only',
      label: 'Totally unknown key',
    })
  })

  it('demotes shape-mismatched values to read-only so the UI never guesses', () => {
    // RGB LED forward_voltage is { r, g, b }, not a single number.
    expect(getPropertyMeta('forward_voltage', { r: 2, g: 3, b: 3 })).toEqual({
      kind: 'read-only',
      label: 'Forward voltage',
      unit: 'V',
    })
    // IR obstacle range_m is a [min, max] array, not a scalar.
    expect(getPropertyMeta('range_m', [0.02, 0.3])).toEqual({
      kind: 'read-only',
      label: 'Detection range',
      unit: 'm',
    })
    // MOSFET / Darlington / RFID tag type is not one of the NPN/PNP choices.
    expect(getPropertyMeta('type', 'nmos')).toEqual({
      kind: 'read-only',
      label: 'Type',
    })
    expect(getPropertyMeta('type', 'mifare_1k')).toEqual({
      kind: 'read-only',
      label: 'Type',
    })
  })
})
