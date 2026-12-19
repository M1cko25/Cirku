import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
let tauri = true
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))
vi.mock('@cirku/ui', () => ({ isTauri: () => tauri }))

import {
  prepareCompilerForSplash,
  reportStartupError,
  reportStartupStatus,
  signalAppReady,
} from './startup'

describe('startup (splash)', () => {
  beforeEach(() => {
    invoke.mockReset()
    invoke.mockResolvedValue(undefined)
    tauri = true
  })

  it('sends status, ready and error to the splash commands', async () => {
    await reportStartupStatus('Loading parts…', 0.5)
    await signalAppReady()
    await reportStartupError(new Error('boom'))
    expect(invoke).toHaveBeenNthCalledWith(1, 'splash_status', {
      text: 'Loading parts…',
      progress: 0.5,
    })
    expect(invoke).toHaveBeenNthCalledWith(2, 'app_ready', {})
    expect(invoke.mock.calls[2]![0]).toBe('splash_error')
    expect((invoke.mock.calls[2]![1] as { message: string }).message).toContain('boom')
  })

  it('runs the compiler data copy through the arduino command', async () => {
    await prepareCompilerForSplash()
    expect(invoke).toHaveBeenCalledWith('ensure_avr_toolchain', {})
  })

  it('does nothing outside the desktop app and never throws', async () => {
    tauri = false
    await signalAppReady()
    expect(invoke).not.toHaveBeenCalled()
    tauri = true
    invoke.mockRejectedValue(new Error('window closed'))
    await expect(signalAppReady()).resolves.toBeUndefined()
  })
})
