import { describe, expect, it } from 'vitest'
import { partCatalog } from './index'
import { getWireJointKind } from './wireJoints'

describe('wire joints (Wire Joints v1)', () => {
  it('sleeves loose leads, bares the tip in terminals, leaves pins and holes alone', () => {
    expect(getWireJointKind('pump_mini', 'positive')).toBe('lead')
    expect(getWireJointKind('battery_aa_2x', 'negative')).toBe('lead')
    expect(getWireJointKind('relay_1ch', 'COM')).toBe('screw')
    expect(getWireJointKind('relay_1ch', 'VCC')).toBeNull()
    expect(getWireJointKind('l298n', 'VS')).toBe('screw')
    expect(getWireJointKind('l298n', 'IN1')).toBeNull()
    expect(getWireJointKind('breadboard_400', 'a1')).toBeNull()
    expect(getWireJointKind('constructor', 'x')).toBeNull()
  })

  it('covers every terminal pin of the catalog', () => {
    for (const part of partCatalog.values()) {
      for (const pin of part.pins) {
        if (pin.type !== 'terminal') continue
        expect(getWireJointKind(part.id, pin.id), `${part.id} ${pin.id}`).toBe('screw')
      }
    }
  })
})
