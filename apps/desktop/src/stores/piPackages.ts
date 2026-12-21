import { defineStore } from 'pinia'
import { ref } from 'vue'
import { piPackagesDownloadMb } from '@cirku/emulators'

/** Remembers that the user agreed to download numpy / OpenCV for Pi scripts (9.4). */
export const PI_PACKAGES_CONSENT_KEY = 'cirku.piWheels.consent.v1'

export interface PiPackagesPrompt {
  names: string[]
  approxMb: number
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * numpy and opencv-python are not bundled with the app (about 14 MB together). The first run of a
 * Pi script that imports them asks the user once; the Pi's Python layer then downloads the wheels
 * from the Pyodide CDN (cdn.jsdelivr.net) and the webview keeps them for the next runs.
 */
export const usePiPackagesStore = defineStore('piPackages', () => {
  const prompt = ref<PiPackagesPrompt | null>(null)
  let resolver: ((ok: boolean) => void) | null = null

  function hasConsent(): boolean {
    return storage()?.getItem(PI_PACKAGES_CONSENT_KEY) === '1'
  }

  /** Resolves true when the packages may be downloaded (already agreed, or the user says yes now). */
  function ask(names: readonly string[]): Promise<boolean> {
    if (names.length === 0 || hasConsent()) return Promise.resolve(true)
    resolver?.(false)
    prompt.value = { names: [...names], approxMb: piPackagesDownloadMb(names) }
    return new Promise((resolve) => {
      resolver = resolve
    })
  }

  function answer(ok: boolean): void {
    if (ok) storage()?.setItem(PI_PACKAGES_CONSENT_KEY, '1')
    prompt.value = null
    resolver?.(ok)
    resolver = null
  }

  return { prompt, hasConsent, ask, answer }
})
