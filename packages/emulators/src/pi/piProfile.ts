import type { GuestBoardProfile } from '../guest/GuestEmulator'

/**
 * The 40-pin header of a Raspberry Pi 4 B / 5 in Tier 1 (behavioural Python, ADR-047): BCM
 * GPIO0–27 at 3.3 V, I2C bus 1 on GPIO2/3, UART on GPIO14/15. No ADC (as on a real Pi).
 */
export const PI_GPIO_PINS: readonly string[] = Array.from({ length: 28 }, (_, i) => `GPIO${i}`)

export const PI_TIER1_PROFILE: GuestBoardProfile = {
  pins: PI_GPIO_PINS,
  aliases: {
    SDA: 'GPIO2',
    SCL: 'GPIO3',
    SDA1: 'GPIO2',
    SCL1: 'GPIO3',
    TXD: 'GPIO14',
    RXD: 'GPIO15',
    ...Object.fromEntries(PI_GPIO_PINS.map((p) => [p.replace('GPIO', 'BCM'), p])),
  },
  logicVoltage: 3.3,
  i2cBusPins: ['GPIO2', 'GPIO3', 'SDA', 'SCL'],
  spiBuses: [
    { sck: 'GPIO11', mosi: 'GPIO10', miso: 'GPIO9', cs: ['GPIO8', 'GPIO7'] },
    { sck: 'GPIO21', mosi: 'GPIO20', miso: 'GPIO19', cs: ['GPIO18', 'GPIO17', 'GPIO16'] },
  ],
  // A Python GPIO call on a Pi 4 takes roughly 5-20 us.
  syscallCostNs: 20_000n,
  bootNs: 0n,
}

/** `pip install` puts pure-Python packages here (saved with the Pi's files in the project). */
export const PI_SITE_PACKAGES = '/home/pi/.local/lib/python3/site-packages'
