import { describe, expect, it } from 'vitest'
import {
  controlPinPairs,
  controlScriptValues,
  controlSourcePartId,
  controlVoltages,
  findControlAtPoint,
  findControlIssues,
  initialControlValues,
  normaliseControlValue,
  partControlSchema,
  type PartControl,
} from './controls'

const make = (raw: unknown): PartControl => partControlSchema.parse(raw)

const up = make({
  kind: 'button',
  id: 'up',
  label: 'Up',
  action: { kind: 'connect_pins', pins: ['UP', 'COM'] },
})
const lock = make({ kind: 'switch', id: 'lock', label: 'Lock', start: true })
const level = make({
  kind: 'slider',
  id: 'level',
  label: 'Level',
  min: 0,
  max: 100,
  step: 5,
  start: 50,
  action: { kind: 'set_voltage', pin: 'AO', atMin: 1, atMax: 3 },
})
const note = make({ kind: 'text', id: 'note', label: 'Note', maxLength: 5 })
const card = make({
  kind: 'tap',
  id: 'card',
  label: 'Card',
  objects: [
    { name: 'Blue card', value: 'A1' },
    { name: 'Finger', value: 7 },
  ],
})
const all = [up, lock, level, note, card]

describe('control values', () => {
  it('starts at the maker\'s values, then the ones saved on the placed part', () => {
    expect(initialControlValues(all)).toEqual({
      up: false,
      lock: true,
      level: 50,
      note: '',
      card: null,
    })
    const saved = { control_values: { lock: false, level: 81, up: true, card: 'Finger', note: 3 } }
    // Presses and taps never start on, and a value of the wrong kind is ignored.
    expect(initialControlValues(all, saved)).toEqual({
      up: false,
      lock: false,
      level: 80,
      note: '',
      card: null,
    })
  })

  it('clamps, snaps to the step and refuses values that do not fit', () => {
    expect(normaliseControlValue(level, 13)).toBe(15)
    expect(normaliseControlValue(level, 999)).toBe(100)
    expect(normaliseControlValue(level, Number.NaN)).toBeUndefined()
    expect(normaliseControlValue(level, '5')).toBeUndefined()
    expect(normaliseControlValue(note, 'abcdefgh')).toBe('abcde')
    expect(normaliseControlValue(card, 'Red card')).toBeUndefined()
    expect(normaliseControlValue(card, null)).toBeNull()
    expect(normaliseControlValue(up, 1)).toBeUndefined()
  })

  it('gives scripts the value of the tapped object, not its name', () => {
    expect(controlScriptValues(all, { card: 'Finger', level: 10 })).toEqual({
      up: false,
      lock: true,
      level: 10,
      note: '',
      card: 7,
    })
  })

  it('turns values into closed contacts and pin voltages', () => {
    expect(controlPinPairs(all, {})).toEqual([])
    // "lock" sends its value to the script, so it closes nothing.
    expect(controlPinPairs(all, { up: true, lock: true })).toEqual([['UP', 'COM']])
    expect(controlVoltages(all, {})).toEqual({ AO: 2 })
    expect(controlVoltages(all, { level: 100 })).toEqual({ AO: 3 })
  })
})

describe('findControlIssues', () => {
  const pins = new Set(['UP', 'COM', 'AO'])
  it('is empty for good controls', () => expect(findControlIssues(all, pins)).toEqual([]))

  it('names the control and what is wrong with it', () => {
    const bad = findControlIssues(
      [
        up,
        { ...up, action: { kind: 'connect_pins', pins: ['UP', 'UP'] } } as PartControl,
        { ...level, min: 9, max: 9 } as PartControl,
        { ...level, id: 'other', start: 200 } as PartControl,
      ],
      new Set(['UP', 'COM']),
    ).join('\n')
    expect(bad).toContain('Two controls use the id "up"')
    expect(bad).toContain('must connect two different pins')
    expect(bad).toContain('min must be below max')
    expect(bad).toContain('the start value must be between 0 and 100')
    expect(bad).toContain('sets pin "AO", which doesn\'t exist')
    expect(bad).toContain('both set the voltage of pin "AO"')
  })
})

describe('findControlAtPoint', () => {
  const spot = (x: number, extra = {}) => ({
    position: [x, 0.003, 0],
    sizeMm: [10, 4],
    featureId: 'f',
    ...extra,
  })
  const at = (id: string, s: object) => make({ kind: 'button', id, label: id, spot: s })

  it('takes the control under the click, and none on the bare board', () => {
    const list = [at('a', spot(0)), at('b', spot(0.02)), level]
    expect(findControlAtPoint(list, [0.004, 0.003, 0.001])?.id).toBe('a')
    expect(findControlAtPoint(list, [0.021, 0, 0])?.id).toBe('b')
    expect(findControlAtPoint(list, [0, 0.003, 0.004])).toBeNull()
  })

  it('follows a turned board item and a round spot on an own model', () => {
    const turned = [at('t', spot(0, { rotationDeg: 90 }))]
    expect(findControlAtPoint(turned, [0, 0.003, 0.004])?.id).toBe('t')
    expect(findControlAtPoint(turned, [0.004, 0.003, 0])).toBeNull()
    const own = [at('o', { position: [0, 0.05, 0], sizeMm: [6, 6] })]
    expect(findControlAtPoint(own, [0.002, 0.05, 0])?.id).toBe('o')
    expect(findControlAtPoint(own, [0, 0, 0])).toBeNull()
  })
})

describe('controlSourcePartId', () => {
  it('finds the library part a copy was made from', () => {
    expect(controlSourcePartId('button_6x6')).toBe('button_6x6')
    expect(controlSourcePartId('custom_a', { behaviour: 'based_on:keypad_4x4' })).toBe('keypad_4x4')
    expect(controlSourcePartId('custom_a', { behaviour: 'script' })).toBe('custom_a')
    expect(controlSourcePartId('custom_a', { properties: { taper: 'linear', angle_deg: 0 } })).toBe(
      'pot_rotary_10k',
    )
    expect(controlSourcePartId('custom_a', {})).toBe('custom_a')
  })
})
