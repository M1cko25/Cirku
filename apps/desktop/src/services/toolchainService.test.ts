import { describe, expect, it } from 'vitest'
import { createMockPlatform } from '@cirku/ui'
import {
  findMissingCoreForPart,
  formatDiskSize,
  formatMissingCorePrompt,
  getRequiredCoreForPart,
} from '@/services/toolchainService'

describe('toolchainService', () => {
  it('maps AVR, ESP32, and RP2040 parts to their board cores', () => {
    expect(getRequiredCoreForPart('uno')?.coreId).toBe('arduino:avr')
    expect(getRequiredCoreForPart('esp32_devkit_v1')?.coreId).toBe('esp32:esp32')
    expect(getRequiredCoreForPart('pico')?.coreId).toBe('rp2040:rp2040')
    expect(getRequiredCoreForPart('pico_w')?.coreId).toBe('rp2040:rp2040')
    expect(getRequiredCoreForPart('led_5mm')).toBeNull()
  })

  it('formats missing-core prompt matching Wiring and Running v1', () => {
    const esp = getRequiredCoreForPart('esp32_devkit_v1')!
    expect(formatMissingCorePrompt(esp)).toBe(
      "The ESP32 compiler isn't installed yet (about 300 MB). Download now?",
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
    expect(findMissingCoreForPart('esp32_devkit_v1', initial)?.coreId).toBe('esp32:esp32')
    expect(findMissingCoreForPart('pico', initial)?.coreId).toBe('rp2040:rp2040')

    const installedEsp = await platform.installBoardCore('esp32:esp32')
    expect(installedEsp.installed).toBe(true)
    expect(installedEsp.version).toBeTruthy()

    const afterInstall = await platform.listInstalledCores()
    expect(findMissingCoreForPart('esp32_devkit_v1', afterInstall)).toBeNull()

    await platform.removeBoardCore('esp32:esp32')
    const afterRemove = await platform.listInstalledCores()
    expect(findMissingCoreForPart('esp32_devkit_v1', afterRemove)?.coreId).toBe('esp32:esp32')
  })
})
