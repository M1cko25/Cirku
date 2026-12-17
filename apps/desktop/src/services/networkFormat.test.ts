import { describe, expect, it } from 'vitest'
import {
  buildTopicTree,
  formatDbm,
  formatMmSs,
  formatNetTime,
  isWifiBoard,
  parseMmSs,
  signalBars,
  stationDot,
} from './networkFormat'

describe('networkFormat', () => {
  it('detects Wi-Fi boards', () => {
    expect(isWifiBoard('esp32_devkit_v1')).toBe(true)
    expect(isWifiBoard('pi5')).toBe(true)
    expect(isWifiBoard('uno')).toBe(false)
  })

  it('maps station status to a dot', () => {
    expect(stationDot('connected')).toBe('connected')
    expect(stationDot('connecting')).toBe('connecting')
    expect(stationDot('no_ap')).toBe('offline')
    expect(stationDot(null)).toBe('offline')
  })

  it('formats signal and times', () => {
    expect(signalBars(-50)).toBe(4)
    expect(signalBars(-58)).toBe(3)
    expect(signalBars(-90)).toBe(0)
    expect(signalBars(null)).toBe(0)
    expect(formatDbm(-58.4)).toBe('-58 dBm')
    expect(formatNetTime(12_400_000_000n)).toBe('00:12.4')
    expect(formatMmSs(90_000_000_000n)).toBe('01:30')
    expect(parseMmSs('00:30')).toBe(30)
    expect(parseMmSs('1:05')).toBe(65)
    expect(parseMmSs('12')).toBe(12)
    expect(parseMmSs('abc')).toBeNull()
  })

  it('groups topics by / levels', () => {
    const rows = buildTopicTree([
      { topic: 'a/b/c', payload: '1', retained: false, atNs: 0n, count: 1 },
      { topic: 'a/x', payload: '2', retained: true, atNs: 0n, count: 1 },
    ])
    expect(rows.map((r) => [r.path, r.depth, r.topic?.payload ?? null])).toEqual([
      ['a', 0, null],
      ['a/b', 1, null],
      ['a/b/c', 2, '1'],
      ['a/x', 1, '2'],
    ])
  })
})
