/// <reference lib="webworker" />
import { loadPyodide, version } from 'pyodide'
import type { GuestInit } from './GuestEmulator'
import { runGuest } from './runGuest'

/**
 * Web Worker entry of one guest board (a Pi's Pyodide or an ESP32 HAL sketch), started by the
 * sim worker (ADR-045). The first message is the `GuestInit` plus where Pyodide's files are.
 */
self.onmessage = (event: MessageEvent<GuestInit & { pyodideIndexURL?: string }>) => {
  const init = event.data
  void runGuest(init, {
    loadPyodide,
    pyodideIndexURL: init.pyodideIndexURL,
    // numpy and opencv-python are not bundled: downloaded on first use (9.4, ADR-096).
    pyodidePackageBaseUrl: `https://cdn.jsdelivr.net/pyodide/v${version}/full/`,
  })
}
