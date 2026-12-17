import type { GuestBoardProfile } from '../guest/GuestEmulator'

/**
 * ESP8266 (NodeMCU and ESP-01) in HAL mode (ADR-054): the same behavioural guest as the ESP32
 * (ADR-046) with ESP8266 pins. Canonical pins are `GPIO<n>` plus the ADC pin `A0`; the part's pin
 * labels are aliases, so a sketch may use `D4` or the raw GPIO number (`2`) for the same pin.
 * 3.3 V logic, 10-bit ADC (0-1023) on A0, Wire on GPIO4 (SDA, D2) / GPIO5 (SCL, D1), the on-board
 * LED on GPIO2 (D4), active LOW.
 */
const GPIO_NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]

export const ESP8266_HAL_PINS: readonly string[] = [...GPIO_NUMBERS.map((n) => `GPIO${n}`), 'A0']

/** NodeMCU silkscreen label → GPIO number (the labels are the part's pin ids). */
export const ESP8266_NODEMCU_PINS: Readonly<Record<string, number>> = {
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
  // The flash pins are broken out on the NodeMCU header (SD2 and SD3 are usable as GPIO9/10).
  SD0: 7,
  SD1: 8,
  SD2: 9,
  SD3: 10,
  CMD: 11,
  CLK: 6,
  // ESP-01 labels.
  IO0: 0,
  IO2: 2,
}

export const ESP8266_HAL_PROFILE: GuestBoardProfile = {
  pins: ESP8266_HAL_PINS,
  aliases: {
    ...Object.fromEntries(Object.entries(ESP8266_NODEMCU_PINS).map(([k, n]) => [k, `GPIO${n}`])),
    SDA: 'GPIO4',
    SCL: 'GPIO5',
    LED_BUILTIN: 'GPIO2',
  },
  logicVoltage: 3.3,
  adcPins: { A0: 0 },
  i2cBusPins: ['GPIO4', 'GPIO5', 'D2', 'D1', 'SDA', 'SCL'],
  // A HAL call on an 80 MHz ESP8266 takes a little over a microsecond.
  syscallCostNs: 1_500n,
  bootNs: 0n,
}
