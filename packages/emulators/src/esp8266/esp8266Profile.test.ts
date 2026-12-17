import { describe, expect, it } from 'vitest'
import { ESP8266_HAL_PINS, ESP8266_HAL_PROFILE, ESP8266_NODEMCU_PINS } from './esp8266Profile'

describe('ESP8266 pin map', () => {
  it('maps NodeMCU labels to GPIO numbers', () => {
    expect(ESP8266_NODEMCU_PINS).toMatchObject({
      D0: 16,
      D1: 5,
      D2: 4,
      D3: 0,
      D4: 2,
      D5: 14,
      D6: 12,
      D7: 13,
      D8: 15,
      RX: 3,
      TX: 1,
    })
  })

  it('resolves every label to a canonical pin the guest knows', () => {
    const aliases = ESP8266_HAL_PROFILE.aliases!
    for (const label of Object.keys(ESP8266_NODEMCU_PINS)) {
      expect(ESP8266_HAL_PINS).toContain(aliases[label])
    }
    expect(aliases.D4).toBe('GPIO2')
    expect(aliases.LED_BUILTIN).toBe('GPIO2')
  })

  it('maps the ESP-01 labels', () => {
    const aliases = ESP8266_HAL_PROFILE.aliases!
    expect([aliases.IO0, aliases.IO2, aliases.RX, aliases.TX]).toEqual([
      'GPIO0',
      'GPIO2',
      'GPIO3',
      'GPIO1',
    ])
  })

  it('has 3.3 V logic, one ADC on A0 and I2C on D2/D1', () => {
    expect(ESP8266_HAL_PROFILE.logicVoltage).toBe(3.3)
    expect(ESP8266_HAL_PROFILE.adcPins).toEqual({ A0: 0 })
    expect(ESP8266_HAL_PROFILE.i2cBusPins).toEqual(
      expect.arrayContaining(['D2', 'D1', 'GPIO4', 'GPIO5']),
    )
  })
})
