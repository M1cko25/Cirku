import { describe, expect, it } from 'vitest'
import {
  defaultCurve,
  formatSteps,
  parseSteps,
  previewPoints,
  sensorFieldsOf,
} from './sensorCurveUi'

describe('sensor curve box helpers (8.4)', () => {
  it('knows which fields each sensor has', () => {
    expect(sensorFieldsOf('dht22').map((f) => f.field)).toEqual(['temperatureC', 'humidityPct'])
    expect(sensorFieldsOf('soil_module').map((f) => f.field)).toEqual(['soilMoisturePct'])
    expect(sensorFieldsOf('led_5mm')).toEqual([])
  })

  it('parses and formats steps', () => {
    expect(parseSteps('6=25, 0=20; bad, 7=x')).toEqual([
      { atHour: 0, value: 20 },
      { atHour: 6, value: 25 },
    ])
    expect(formatSteps([{ atHour: 0, value: 20 }])).toBe('0=20')
  })

  it('draws a 24 h preview inside the box', () => {
    const [info] = sensorFieldsOf('dht22')
    const pts = previewPoints(defaultCurve('dayNight', info!), info!, 0, 100, 20, 4)
      .split(' ')
      .map((p) => p.split(',').map(Number))
    expect(pts).toHaveLength(5)
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(20)
    }
  })
})
