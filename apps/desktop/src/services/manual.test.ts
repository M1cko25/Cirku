import { describe, expect, it } from 'vitest'
import type { CatalogPartItem } from '@/types/parts'
import { MANUAL_PAGES, manualUrl, partManualPath, problemManualPath } from './manual'
import { getCatalogPart } from './partsCatalog'

describe('links to the manual (10.11)', () => {
  it('links built-in parts to their page, and people’s own parts to nothing', () => {
    const led = getCatalogPart('led_5mm')!
    expect(manualUrl(partManualPath(led)!)).toMatch(/^https:\/\/[^/]+\/parts\/led_5mm$/)
    const own = { ...led, custom: { badge: null, source: 'local' } } as CatalogPartItem
    expect(partManualPath(own)).toBeNull()
    expect(partManualPath(undefined)).toBeNull()
  })

  it('sends each problem to the heading that explains it', () => {
    const at = (id: string, severity: 'error' | 'warning', source?: 'erc' | 'compiler' | 'model') =>
      problemManualPath({ id, severity, source })
    expect(at('erc:short_vcc_gnd:net-1', 'error', 'erc')).toBe(MANUAL_PAGES.problemErrors)
    expect(at('erc:led_no_resistor:led-1', 'warning', 'erc')).toBe(MANUAL_PAGES.problemWarnings)
    expect(at('wiring-occupancy:uno-1:D2', 'warning')).toBe(MANUAL_PAGES.problemWarnings)
    expect(at('c-1', 'error', 'compiler')).toBe(MANUAL_PAGES.compilerErrors)
  })

  it('gives no link to a problem the manual does not explain', () => {
    expect(
      problemManualPath({ id: 'erc:invalid_pin:x', severity: 'error', source: 'erc' }),
    ).toBeNull()
    expect(problemManualPath({ id: 'model-1', severity: 'error', source: 'model' })).toBeNull()
  })
})
