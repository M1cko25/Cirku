import { getVersion } from '@tauri-apps/api/app'
import type { Platform } from './types'

export function createDesktopPlatform(): Platform {
  return {
    kind: 'desktop',
    appVersion: () => getVersion(),
  }
}
