import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@cirku/ui'

/**
 * Talks to the splash window (Phase 7.10, ADR-070). All of it is a no-op outside the desktop app
 * and never throws: the splash must not be able to break the app it is covering.
 */
async function call(cmd: string, args: Record<string, unknown>): Promise<void> {
  if (!isTauri()) return
  try {
    await invoke(cmd, args)
  } catch {
    // The splash may already be closed.
  }
}

/** The splash's grey status line; `progress` (0..1) shows its thin bar. */
export function reportStartupStatus(text: string, progress?: number): Promise<void> {
  return call('splash_status', { text, progress: progress ?? null })
}

/** The app drew its first frame: show the main window and fade the splash out. */
export function signalAppReady(): Promise<void> {
  return call('app_ready', {})
}

/** Start failed: the splash shows the message with "Copy details" and "Quit". */
export function reportStartupError(error: unknown): Promise<void> {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
  return call('splash_error', { message })
}
