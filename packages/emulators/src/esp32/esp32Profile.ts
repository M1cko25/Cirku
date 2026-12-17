import type { GuestBoardProfile } from '../guest/GuestEmulator'

/**
 * ESP32 DevKit V1 in HAL mode (behavioural, ADR-046): pins are the manifest's `Dn` ids (GPIOn),
 * 3.3 V logic, ADC1 on GPIO32–39 and ADC2 on its usual pins, Wire on GPIO21 (SDA) / GPIO22
 * (SCL), the on-board LED on GPIO2.
 */
const GPIO_NUMBERS = [
  0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39,
]

export const ESP32_HAL_PINS: readonly string[] = GPIO_NUMBERS.map((n) => `D${n}`)

export const ESP32_HAL_PROFILE: GuestBoardProfile = {
  pins: ESP32_HAL_PINS,
  aliases: {
    ...Object.fromEntries(GPIO_NUMBERS.map((n) => [`GPIO${n}`, `D${n}`])),
    VP: 'D36',
    VN: 'D39',
    TX0: 'D1',
    RX0: 'D3',
    TX2: 'D17',
    RX2: 'D16',
    SDA: 'D21',
    SCL: 'D22',
    LED_BUILTIN: 'D2',
  },
  logicVoltage: 3.3,
  adcPins: {
    D36: 0,
    D39: 3,
    D32: 4,
    D33: 5,
    D34: 6,
    D35: 7,
    D4: 10,
    D0: 11,
    D2: 12,
    D15: 13,
    D13: 14,
    D12: 15,
    D14: 16,
    D27: 17,
    D25: 18,
    D26: 19,
  },
  i2cBusPins: ['D21', 'D22', 'SDA', 'SCL'],
  // A HAL call (digitalWrite, a Wi-Fi status check) on a 240 MHz ESP32 takes about a microsecond.
  syscallCostNs: 1_000n,
  bootNs: 0n,
}
