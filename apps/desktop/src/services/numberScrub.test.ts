import { describe, expect, it } from 'vitest'
import { applyScrub, classifyField, dragSteps, scrubStep, wheelSteps } from './numberScrub'

const none = { ctrl: false, shift: false }

describe('numberScrub', () => {
  it('classifies fields by their label', () => {
    expect(classifyField('X mm')).toBe('length')
    expect(classifyField('Hole diameter mm')).toBe('length')
    expect(classifyField('Rotate °')).toBe('angle')
    expect(classifyField('Pins per row')).toBe('other')
  })

  it('picks the step from the modifiers', () => {
    expect(scrubStep('length', none)).toBe(0.1)
    expect(scrubStep('length', { ctrl: true, shift: false })).toBe(1)
    expect(scrubStep('length', { ctrl: false, shift: true })).toBe(0.01)
    expect(scrubStep('angle', none)).toBe(15)
    expect(scrubStep('angle', { ctrl: false, shift: true })).toBe(1)
    expect(scrubStep('other', none, 0.1)).toBe(0.1)
    expect(scrubStep('other', none, 0)).toBe(1)
  })

  it('applies steps without float noise and clamps', () => {
    let v = 0
    for (let i = 0; i < 3; i++) v = applyScrub(v, 1, 0.1)
    expect(v).toBe(0.3)
    expect(applyScrub(1, -3, 1, 1)).toBe(1)
    expect(applyScrub(58, 5, 1, 1, 60)).toBe(60)
    expect(applyScrub(90, 1, 15)).toBe(105)
  })

  it('one wheel notch is one step, up raises', () => {
    expect(wheelSteps(-120)).toBe(1)
    expect(wheelSteps(3)).toBe(-1)
    expect(wheelSteps(0)).toBe(0)
  })

  it('turns drag pixels into steps and keeps the remainder', () => {
    expect(dragSteps(20)).toEqual({ steps: 2, rest: 4 })
    expect(dragSteps(-20)).toEqual({ steps: -2, rest: -4 })
    expect(dragSteps(5)).toEqual({ steps: 0, rest: 5 })
  })
})
