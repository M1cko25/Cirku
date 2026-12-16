import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { checkCustomPartDraft } from '@cirku/parts/custom'
import { buildSpecGeometry, listSpecPinIds, partSpecSchema } from '@cirku/parts/spec'
import {
  draftFromSpecFile,
  draftToCheckInput,
  finalPartId,
  guessPinDefaults,
  newDraftBase,
  renamePinInSpec,
  syncPinsWithSpec,
} from './partBuilderService'

const NOW = '2026-12-16T00:00:00.000Z'

describe('partBuilderService', () => {
  it('guesses pin type and voltage from common names', () => {
    expect(guessPinDefaults('GND_2')).toEqual({ type: 'gnd', voltage: 0 })
    expect(guessPinDefaults('5V')).toEqual({ type: 'power', voltage: 5 })
    expect(guessPinDefaults('3V3')).toEqual({ type: 'power', voltage: 3.3 })
    expect(guessPinDefaults('VCC')).toEqual({ type: 'power' })
    expect(guessPinDefaults('A0')).toEqual({ type: 'analog' })
    expect(guessPinDefaults('D7')).toEqual({ type: 'digital' })
  })

  it('syncs pin rows with the spec and keeps user edits', () => {
    const spec = partSpecSchema.parse({
      body: { widthMm: 20, depthMm: 20 },
      features: [{ kind: 'header', id: 'j1', xMm: 0, yMm: 0, cols: 2, pinIds: ['VCC', 'GND'] }],
    })
    const geo = buildSpecGeometry(spec)
    const rows = syncPinsWithSpec(
      [{ id: 'VCC', label: 'Power in', type: 'power', voltage: 5 }],
      geo.pins,
    )
    expect(rows.map((r) => r.id)).toEqual(['VCC', 'GND'])
    expect(rows[0]!.label).toBe('Power in')
    expect(rows[1]).toMatchObject({ type: 'gnd', voltage: 0 })
    expect(rows[1]!.position3d).toBeDefined()
  })

  it('renames a header pin in spec.json', () => {
    const spec = partSpecSchema.parse({
      body: { widthMm: 20, depthMm: 20 },
      features: [{ kind: 'header', id: 'j1', xMm: 0, yMm: 0, cols: 3 }],
    })
    const renamed = renamePinInSpec(spec, 'j1_2', 'OUT')!
    expect(listSpecPinIds(renamed)).toEqual(['j1_1', 'OUT', 'j1_3'])
    const back = renamePinInSpec(renamed, 'OUT', 'j1_2')!
    expect(back.features[0]).not.toHaveProperty('pinIds', ['j1_1', 'j1_2'])
    expect(listSpecPinIds(back)).toEqual(['j1_1', 'j1_2', 'j1_3'])
  })

  it('reads an AI spec file with part info, marks it AI-made and lists what is missing', () => {
    const r = draftFromSpecFile(
      {
        name: 'gizDuino X',
        category: 'boards',
        madeBy: 'Some AI',
        basedOn: 'uno',
        spec: {
          body: { widthMm: 68.6, depthMm: 53.4, color: '#1d4ed8' },
          features: [
            { kind: 'header', id: 'pwr', xMm: 0, yMm: 20, cols: 3, pinIds: ['5V', 'GND', 'D13'] },
          ],
        },
      },
      partCatalog,
      NOW,
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.draft.origin).toBe('ai')
    expect(r.draft.behaviour).toEqual({ kind: 'based_on', partId: 'uno' })
    expect(finalPartId(r.draft)).toMatch(/^custom_gizduino_x_[a-z0-9]+$/)
    const geo = buildSpecGeometry(r.draft.spec)
    r.draft.pins = syncPinsWithSpec(r.draft.pins, geo.pins)
    const issues = checkCustomPartDraft(draftToCheckInput(r.draft, geo.triangleCount), {
      library: partCatalog,
    })
    // D13 has no voltage yet (guessed digital); 5V and GND are guessed.
    expect(issues).toEqual(['1 pin has no voltage'])
  })

  it('rejects spec files without a board', () => {
    expect(draftFromSpecFile({ name: 'x' }, partCatalog, NOW).ok).toBe(false)
  })

  it('new drafts start blank and need a name and pins', () => {
    const d = newDraftBase(NOW)
    const issues = checkCustomPartDraft(draftToCheckInput(d, 0), { library: partCatalog })
    expect(issues).toContain('Give the part a name')
    expect(issues).toContain('Add at least one pin')
  })
})
