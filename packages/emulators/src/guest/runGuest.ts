import type { GuestInit } from './GuestEmulator'
import { runPiGuest, type LoadPyodide } from '../pi/piGuest'

/** Environment-specific pieces a guest worker passes in (browser vs Node tests). */
export interface GuestRuntimeDeps {
  readonly loadPyodide?: LoadPyodide
  /** Where Pyodide's files are (bundled with the app; no download at run time). */
  readonly pyodideIndexURL?: string
  /** Where Pyodide wheels that are not bundled (numpy, opencv-python) come from; default: its own CDN. */
  readonly pyodidePackageBaseUrl?: string
}

/** Entry point of a guest worker: runs one board's program until it exits. */
export async function runGuest(init: GuestInit, deps: GuestRuntimeDeps): Promise<void> {
  if (init.kind === 'pi') {
    if (!deps.loadPyodide) throw new Error('Pyodide is not available in this worker')
    await runPiGuest(init, deps.loadPyodide, deps.pyodideIndexURL, deps.pyodidePackageBaseUrl)
    return
  }
  const { runHalGuest } = await import('../esp32/halGuest')
  await runHalGuest(init)
}
