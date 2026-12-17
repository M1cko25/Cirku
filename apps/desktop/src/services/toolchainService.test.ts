import { describe, expect, it } from 'vitest'
import { createMockPlatform } from '@cirku/ui'
import {
  canUpdate,
  findMissingCoreForPart,
  formatDiskSize,
  formatMissingCorePrompt,
  getRequiredCoreForPart,
  isListedInSettings,
  parseMissingCoreError,
} from '@/services/toolchainService'

describe('toolchainService', () => {
  it('maps AVR, ESP32, and RP2040 parts to their board cores', () => {
    expect(getRequiredCoreForPart('uno')?.coreId).toBe('arduino:avr')
    expect(getRequiredCoreForPart('esp32_devkit_v1')?.coreId).toBe('cirku:zig')
    expect(getRequiredCoreForPart('esp32_devkit_v1')?.fqbn).toBe('cirku:esp32hal:devkit')
    expect(getRequiredCoreForPart('pico')?.coreId).toBe('rp2040:rp2040')
    expect(getRequiredCoreForPart('pico_w')?.coreId).toBe('rp2040:rp2040')
    expect(getRequiredCoreForPart('led_5mm')).toBeNull()
  })

  it('formats missing-core prompt matching Wiring and Running v1', () => {
    const esp = getRequiredCoreForPart('esp32_devkit_v1')!
    expect(formatMissingCorePrompt(esp)).toBe(
      "The ESP32 compiler isn't installed yet (about 100 MB). Download now?",
    )
    const rp = getRequiredCoreForPart('pico')!
    expect(formatMissingCorePrompt(rp)).toBe(
      "The RP2040 compiler isn't installed yet (about 210 MB). Download now?",
    )
  })

  it('formats disk usage cleanly', () => {
    expect(formatDiskSize(0)).toBe('—')
    expect(formatDiskSize(148 * 1024 * 1024)).toBe('148 MB')
    expect(formatDiskSize(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB')
  })

  it('detects missing ESP32/RP2040 core and updates after mock install/remove', async () => {
    const platform = createMockPlatform()
    const initial = await platform.listInstalledCores()
    expect(findMissingCoreForPart('uno', initial)).toBeNull()
    expect(findMissingCoreForPart('esp32_devkit_v1', initial)?.coreId).toBe('cirku:zig')
    expect(findMissingCoreForPart('pico', initial)?.coreId).toBe('rp2040:rp2040')

    const installedEsp = await platform.installBoardCore('cirku:zig')
    expect(installedEsp.installed).toBe(true)
    expect(installedEsp.version).toBeTruthy()

    const afterInstall = await platform.listInstalledCores()
    expect(findMissingCoreForPart('esp32_devkit_v1', afterInstall)).toBeNull()

    await platform.removeBoardCore('cirku:zig')
    const afterRemove = await platform.listInstalledCores()
    expect(findMissingCoreForPart('esp32_devkit_v1', afterRemove)?.coreId).toBe('cirku:zig')
  })

  it('lists the old arduino-cli ESP32 core only while it is installed', () => {
    expect(isListedInSettings({ id: 'esp32:esp32', installed: false })).toBe(false)
    expect(isListedInSettings({ id: 'esp32:esp32', installed: true })).toBe(true)
    expect(isListedInSettings({ id: 'cirku:zig', installed: false })).toBe(true)
    expect(canUpdate('esp32:esp32')).toBe(false)
    expect(canUpdate('cirku:zig')).toBe(false)
    expect(canUpdate('rp2040:rp2040')).toBe(true)
  })

  it('parses the desktop CORE_NOT_INSTALLED compile error', () => {
    expect(
      parseMissingCoreError('CORE_NOT_INSTALLED:cirku:zig: The ESP32 compiler is not installed.'),
    ).toEqual({
      coreId: 'cirku:zig',
      text: 'The ESP32 compiler is not installed.',
    })
    expect(parseMissingCoreError('sketch.ino:1:1: error')).toBeNull()
  })
})
