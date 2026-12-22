import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { partControlSchema } from '@cirku/parts/sdk'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance } from '@cirku/project-format'
import { knobTargets, knobText, knobValueAt, viewportControlState } from './partControlsView'

const spot = (featureId: string) => ({
  featureId,
  position: [0, 0, 0],
  sizeMm: [6, 6],
  rotationDeg: 0,
})
const own = {
  ...partCatalog.get('pir_hcsr501')!,
  id: 'custom_x',
  controls: [
    { kind: 'button', id: 'up', label: 'Up', spot: spot('b1') },
    { kind: 'button', id: 'hidden', label: 'Hidden' },
    { kind: 'switch', id: 'on', label: 'On', spot: spot('b2') },
    {
      kind: 'slider',
      id: 'vol',
      label: 'Volume',
      min: 0,
      max: 10,
      step: 2,
      start: 4,
      unit: 'dB',
      spot: spot('rv1'),
    },
  ].map((c) => partControlSchema.parse(c)),
} as PartManifest
const part = (partId: string) => ({ id: 'p', partId, properties: {} }) as unknown as PartInstance
const read = {
  trimmer: () => 7,
  controls: () => ({ up: true, hidden: true, on: false, vol: 5 }),
}

describe('controls in the 3D view', () => {
  it('shows only controls that have a place, with what is pressed and turned', () => {
    const s = viewportControlState(part('custom_x'), own, read, null)
    expect(s.controls!.map((c) => c.id)).toEqual(['up', 'on', 'vol'])
    expect(s.pressedControls).toEqual(['up'])
    expect(s.knobs).toEqual([{ id: 'vol', label: 'Volume', node: 'ctrl_rv1', ratio: 0.5 }])
  })

  it('follows the slider being dragged on that part only', () => {
    const turned = (partId: string) =>
      viewportControlState(part('custom_x'), own, read, { partId, id: 'vol', value: 10 }).knobs![0]!
        .ratio
    expect(turned('p')).toBe(1)
    expect(turned('other')).toBe(0.5)
  })

  it('gives a copy the screws and the controls of the original', () => {
    const copy = {
      ...partCatalog.get('pir_hcsr501')!,
      id: 'custom_c',
      behaviour: 'based_on:pir_hcsr501',
    }
    const s = viewportControlState(part('custom_c'), copy, read, null)
    expect(s.controlPartId).toBe('pir_hcsr501')
    expect(s.knobs!.map((k) => k.node)).toEqual(['ctrl_sensitivity', 'ctrl_delay'])
  })

  it('snaps a user-built slider to its steps', () => {
    const [vol] = knobTargets('custom_x', own)
    expect(knobValueAt(vol!, 0.47)).toBe(4)
    expect(knobText(vol!, 4)).toBe('4 dB')
  })
})
