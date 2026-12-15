import type { Platform } from './types'

/** Fake platform for Vitest and for running the UI in a plain browser during development. */
export function createMockPlatform(overrides: Partial<Platform> = {}): Platform {
  return {
    kind: 'mock',
    appVersion: async () => '0.0.0-mock',
    ...overrides,
  }
}
