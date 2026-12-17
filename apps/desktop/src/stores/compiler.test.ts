import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMockPlatform } from '@cirku/ui'
import { useCompilerStore } from './compiler'
import { useProjectStore } from './project'

describe('useCompilerStore first-use downloads', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('opens the ESP32 compiler download on the first ESP32 compile, even after dismissing it', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    projectStore.run('add_part', { id: 'esp-1', partId: 'esp32_devkit_v1', name: 'ESP32 1' })

    await compilerStore.refreshInstalledCores(platform)
    expect(compilerStore.checkMissingCoreForPart('esp32_devkit_v1')).toBe(true)
    compilerStore.dismissCorePrompt()
    expect(compilerStore.pendingCorePrompt).toBeNull()

    const result = await compilerStore.compileBoard(platform, 'esp-1')
    expect(result.success).toBe(false)
    expect(result.diagnostics[0]?.message).toContain('ESP32 compiler is not installed')
    expect(compilerStore.pendingCorePrompt?.coreId).toBe('cirku:zig')
    expect(compilerStore.pendingCorePrompt?.approxDownloadMb).toBe(100)
  })

  it('compiles straight away once the compiler is installed', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    projectStore.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })

    const result = await compilerStore.compileBoard(platform, 'uno-1')
    expect(result.success).toBe(true)
    expect(compilerStore.pendingCorePrompt).toBeNull()
  })

  it('turns a CORE_NOT_INSTALLED error from the desktop app into the download dialog', async () => {
    const base = createMockPlatform()
    const platform = {
      ...base,
      // The installed list still says "installed" (cut off after the last check); the backend knows better.
      listInstalledCores: async () =>
        (await base.listInstalledCores()).map((c) => ({ ...c, installed: true })),
      compileSketch: async () => {
        throw new Error(
          'CORE_NOT_INSTALLED:rp2040:rp2040: Raspberry Pi Pico / RP2040 is not installed. Download it from Settings → Compilers.',
        )
      },
    }
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    projectStore.run('add_part', { id: 'pico-1', partId: 'pico', name: 'Pico 1' })

    const result = await compilerStore.compileBoard(platform, 'pico-1')
    expect(result.success).toBe(false)
    expect(result.diagnostics[0]?.message).toBe(
      'Raspberry Pi Pico / RP2040 is not installed. Download it from Settings → Compilers.',
    )
    expect(compilerStore.pendingCorePrompt?.coreId).toBe('rp2040:rp2040')
  })
})
