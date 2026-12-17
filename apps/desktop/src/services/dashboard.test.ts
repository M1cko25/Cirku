import { describe, expect, it } from 'vitest'
import {
  chartPoints,
  chartRange,
  clampCellRect,
  createWidgetInput,
  findFreeCell,
  formatWidgetValue,
  gaugeRatio,
  parsePayloadNumber,
  switchStateFromPayload,
} from './dashboard'

describe('dashboard value parsing', () => {
  it('reads plain numbers', () => {
    expect(parsePayloadNumber('23.5')).toBe(23.5)
    expect(parsePayloadNumber(' -4 ')).toBe(-4)
    expect(parsePayloadNumber('hello')).toBeNull()
    expect(parsePayloadNumber('')).toBeNull()
    expect(parsePayloadNumber(null)).toBeNull()
  })

  it('reads a JSON field path', () => {
    const payload = '{"temp":21.5,"data":{"raw":512,"list":[3,4]},"ok":true}'
    expect(parsePayloadNumber(payload, 'temp')).toBe(21.5)
    expect(parsePayloadNumber(payload, 'data.raw')).toBe(512)
    expect(parsePayloadNumber(payload, 'data.list.1')).toBe(4)
    expect(parsePayloadNumber(payload, 'ok')).toBe(1)
    expect(parsePayloadNumber(payload, 'missing')).toBeNull()
    expect(parsePayloadNumber('not json', 'temp')).toBeNull()
    expect(parsePayloadNumber('{"value":"7"}')).toBe(7)
  })

  it('formats values for tiles', () => {
    expect(formatWidgetValue(null)).toBe('—')
    expect(formatWidgetValue('3.14159')).toBe('3.14')
    expect(formatWidgetValue('open')).toBe('open')
    expect(formatWidgetValue('{"s":"idle"}', 's')).toBe('idle')
  })

  it('maps switch payloads', () => {
    expect(switchStateFromPayload('ON', 'ON', 'OFF')).toBe(true)
    expect(switchStateFromPayload('OFF', 'ON', 'OFF')).toBe(false)
    expect(switchStateFromPayload('1', 'go', 'stop')).toBe(true)
    expect(switchStateFromPayload('maybe', 'ON', 'OFF')).toBeNull()
  })

  it('computes gauge ratio and chart data', () => {
    expect(gaugeRatio(25, 0, 50)).toBe(0.5)
    expect(gaugeRatio(99, 0, 50)).toBe(1)
    const samples = [
      { t: 1, value: '10' },
      { t: 5, value: 'x' },
      { t: 8, value: '20' },
    ]
    expect(chartPoints(samples, undefined, 10, 5)).toEqual([{ t: 8, v: 20 }])
    expect(chartRange([{ t: 0, v: 5 }])).toEqual({ min: 4, max: 6 })
  })
})

describe('dashboard grid helpers', () => {
  it('clamps rectangles to the 12-column grid', () => {
    expect(clampCellRect({ x: 11, y: -2, w: 4, h: 0 })).toEqual({ x: 8, y: 0, w: 4, h: 1 })
  })

  it('finds a free cell and creates default widgets', () => {
    expect(findFreeCell(6, 2, [{ x: 0, y: 0, w: 8, h: 2 }])).toEqual({ x: 0, y: 2, w: 6, h: 2 })
    const gauge = createWidgetInput('gauge', null, [])
    expect(gauge).toMatchObject({ id: 'gauge-1', x: 0, y: 0, w: 3, h: 3, min: 0, max: 100 })
    const sw = createWidgetInput('switch', { x: 11, y: 1 }, [gauge])
    expect(sw).toMatchObject({ id: 'switch-1', x: 9, y: 1, onPayload: 'ON', offPayload: 'OFF' })
  })
})
