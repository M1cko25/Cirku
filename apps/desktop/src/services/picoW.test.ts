import { describe, expect, it } from 'vitest'
import { getArduinoBoardSpec, isArduinoBoardPartId } from './compilerService'

describe('Pico W', () => {
  it('is a code board that runs on the RP2040 emulator', () => {
    expect(isArduinoBoardPartId('pico_w')).toBe(true)
    const spec = getArduinoBoardSpec('pico_w')
    expect(spec?.mcu).toBe('rp2040')
    // Plain Pico variant: the Pico W variant starts the CYW43 Wi-Fi chip, which is not emulated.
    expect(spec?.fqbn).toBe('rp2040:rp2040:rpipico')
  })
})
