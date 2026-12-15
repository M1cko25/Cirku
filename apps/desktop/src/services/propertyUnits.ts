import type { NumberPropertyMeta, ReadOnlyPropertyMeta } from '@cirku/parts'

const SI_PREFIXES: Readonly<Record<string, number>> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
}

const UNIT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  Ω: ['ω', 'ohm', 'ohms', 'r'],
  F: ['f', 'farad', 'farads'],
  Hz: ['hz', 'hertz'],
  A: ['a', 'amp', 'amps'],
  V: ['v', 'volt', 'volts'],
  s: ['s', 'sec', 'secs'],
  m: ['m', 'meter', 'meters', 'metre', 'metres'],
  Ah: ['ah'],
  '%': ['%', 'pct'],
  '°': ['°', 'deg', 'degree', 'degrees'],
  '': [],
}

const SI_SCALABLE_UNITS = new Set(['Ω', 'F', 'Hz', 'A', 'V', 's', 'm', 'Ah'])

/** Format a number cleanly without trailing float precision noise or "-0". */
export function formatCleanNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (Math.abs(value) < 1e-12) return '0'
  const rounded = Number(value.toPrecision(6))
  return String(rounded)
}

function matchesUnitAlias(text: string, baseUnit: string): boolean {
  const aliases = UNIT_ALIASES[baseUnit]
  if (!aliases || aliases.length === 0) return false
  const lower = text.toLowerCase()
  return aliases.includes(lower)
}

/** Format a stored numeric property value with an idiomatic unit/prefix string (e.g. "10 kΩ", "2300 Hz", "20 mA", "100 nF"). */
export function formatPropertyNumber(
  storedValue: number,
  meta: Pick<NumberPropertyMeta, 'unit' | 'storageUnit' | 'storageToBaseFactor'>,
): string {
  if (!Number.isFinite(storedValue)) return ''
  const factor = meta.storageToBaseFactor ?? 1
  const baseVal = storedValue * factor
  const abs = Math.abs(baseVal)

  switch (meta.unit) {
    case '':
      return formatCleanNumber(baseVal)
    case '%':
      return `${formatCleanNumber(baseVal)}%`
    case '°':
      return `${formatCleanNumber(baseVal)}°`
    case 'Ω':
      if (abs >= 1e6) return `${formatCleanNumber(baseVal / 1e6)} MΩ`
      if (abs >= 1e3) return `${formatCleanNumber(baseVal / 1e3)} kΩ`
      if (abs > 0 && abs < 1) return `${formatCleanNumber(baseVal * 1e3)} mΩ`
      return `${formatCleanNumber(baseVal)} Ω`
    case 'F':
      if (abs === 0) return '0 F'
      if (abs >= 1) return `${formatCleanNumber(baseVal)} F`
      if (abs >= 1e-6) return `${formatCleanNumber(baseVal * 1e6)} µF`
      if (abs >= 1e-9) return `${formatCleanNumber(baseVal * 1e9)} nF`
      return `${formatCleanNumber(baseVal * 1e12)} pF`
    case 'Hz':
      if (abs >= 1e9) return `${formatCleanNumber(baseVal / 1e9)} GHz`
      if (abs >= 1e6) return `${formatCleanNumber(baseVal / 1e6)} MHz`
      if (abs >= 1e4) return `${formatCleanNumber(baseVal / 1e3)} kHz`
      return `${formatCleanNumber(baseVal)} Hz`
    case 'A':
      if (abs === 0) return meta.storageUnit ? `0 ${meta.storageUnit}` : '0 A'
      if (abs >= 1) return `${formatCleanNumber(baseVal)} A`
      if (abs >= 1e-3) return `${formatCleanNumber(baseVal * 1e3)} mA`
      return `${formatCleanNumber(baseVal * 1e6)} µA`
    case 'V':
      if (abs >= 1e3) return `${formatCleanNumber(baseVal / 1e3)} kV`
      if (abs > 0 && abs < 0.05) return `${formatCleanNumber(baseVal * 1e3)} mV`
      return `${formatCleanNumber(baseVal)} V`
    case 's':
      if (abs === 0) return meta.storageUnit ? `0 ${meta.storageUnit}` : '0 s'
      if (abs >= 1) return `${formatCleanNumber(baseVal)} s`
      if (abs >= 1e-3) return `${formatCleanNumber(baseVal * 1e3)} ms`
      if (abs >= 1e-6) return `${formatCleanNumber(baseVal * 1e6)} µs`
      return `${formatCleanNumber(baseVal * 1e9)} ns`
    case 'm':
      if (meta.storageUnit === 'mm' && abs < 1) return `${formatCleanNumber(baseVal * 1e3)} mm`
      return `${formatCleanNumber(baseVal)} m`
    case 'Ah':
      if (meta.storageUnit === 'mAh' && abs < 10) return `${formatCleanNumber(baseVal * 1e3)} mAh`
      return `${formatCleanNumber(baseVal)} Ah`
    default:
      return meta.unit ? `${formatCleanNumber(baseVal)} ${meta.unit}` : formatCleanNumber(baseVal)
  }
}

/**
 * Parse a user-entered numeric string with optional SI prefix and unit
 * (e.g. "4.7k", "100n", "2.2 µF", "10kΩ", "2300 Hz", "20 mA", "0.02 A")
 * into the property's stored numeric value, or return `null` if invalid or out of bounds.
 */
export function parsePropertyNumber(raw: string, meta: NumberPropertyMeta): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/i.exec(trimmed)
  if (!match?.[1]) return null

  const numeric = Number(match[1])
  if (!Number.isFinite(numeric)) return null

  const suffix = (match[2] ?? '').trim()
  const factor = meta.storageToBaseFactor ?? 1
  let stored: number

  if (!suffix) {
    // Bare number: percentages divide by 100 into stored fraction; all other fields use stored units.
    stored = meta.unit === '%' ? numeric / factor : numeric
  } else if (matchesUnitAlias(suffix, meta.unit)) {
    // Exact base unit without SI prefix (e.g. "10 Ω", "2 V", "0.02 A", "5%", "90°", "2 m").
    stored = numeric / factor
  } else if (SI_SCALABLE_UNITS.has(meta.unit)) {
    const prefixChar = suffix[0]
    const prefixScale = prefixChar ? SI_PREFIXES[prefixChar] : undefined
    if (prefixScale === undefined) return null

    const rest = suffix.slice(1).trim()
    if (rest && !matchesUnitAlias(rest, meta.unit)) return null

    const baseVal = numeric * prefixScale
    stored = baseVal / factor
  } else {
    return null
  }

  if (!Number.isFinite(stored)) return null
  const clean = Math.abs(stored) < 1e-15 ? 0 : Number(stored.toPrecision(10))

  if (meta.min !== undefined && clean < meta.min) return null
  if (meta.max !== undefined && clean > meta.max) return null
  if (meta.integer && !Number.isInteger(clean)) return null

  return clean
}

/** Format a read-only property value (scalar, range, boolean, list, or structured map) for display. */
export function formatReadOnlyPropertyValue(value: unknown, meta: ReadOnlyPropertyMeta): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string') return value
  if (typeof value === 'number') {
    if (meta.unit) {
      return formatPropertyNumber(value, {
        unit: meta.unit,
        storageToBaseFactor: meta.storageToBaseFactor,
      })
    }
    return formatCleanNumber(value)
  }
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
      const unitSuffix = meta.unit ? (meta.unit === '%' ? '%' : ` ${meta.unit}`) : ''
      return `${formatCleanNumber(value[0])}–${formatCleanNumber(value[1])}${unitSuffix}`
    }
    if (value.every((v) => typeof v === 'string' || typeof v === 'number')) {
      const unitSuffix = meta.unit ? ` ${meta.unit}` : ''
      return `${value.join(', ')}${unitSuffix}`
    }
    return `${value.length} items`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    if (
      entries.length <= 4 &&
      entries.every(([, v]) => typeof v === 'number' || typeof v === 'string')
    ) {
      const unitSuffix = meta.unit ? ` ${meta.unit}` : ''
      return entries.map(([k, v]) => `${k.toUpperCase()} ${String(v)}${unitSuffix}`).join(' · ')
    }
    return `${entries.length} entries`
  }
  return String(value)
}

/** Format vertical-axis rotation angle in degrees (e.g. "0°", "90°", "22.5°"). */
export function formatRotationDeg(deg: number): string {
  if (!Number.isFinite(deg)) return '0°'
  const normalized = ((deg % 360) + 360) % 360
  const rounded = Math.round(normalized * 10) / 10
  const clean = rounded >= 360 || Math.abs(rounded) < 1e-4 ? 0 : rounded
  return `${clean}°`
}

/** Parse a rotation angle input in degrees (accepts optional "°" or "deg" suffix). */
export function parseRotationDeg(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:°|deg|degrees?)?$/i.exec(trimmed)
  if (!match?.[1]) return null
  const deg = Number(match[1])
  if (!Number.isFinite(deg)) return null
  return deg
}
